import { type MediaEvent, MediaEventName, signWebhook } from "@devultur/core";
import { type Context, Hono } from "hono";
import { inBackground } from "../background";
import { isTranscodeWebhookAuthorized, KV_JOB_TTL_SECONDS, KvPrefix } from "../helpers";
import { emitProcessingEvent, signingTargetFor } from "../media-events/emit";
import { readJobTarget } from "../media-events/job-target";
import type { WebhookTarget } from "../media-events/target";
import { markTranscodeCompleted } from "../object-lock/transcode-marker";
import { getPluginHooks } from "../plugin-hooks";
import type { RequestState } from "../request-state";
import { addRouteResult } from "../route-result";
import {
	JOB_TICKET_HEADER,
	verifyJobLocation,
	verifyJobOriginalVersion,
	verifyJobTicket,
} from "../transcode/job-ticket";
import { logEncodeMetrics, parseEncodeMetrics, withoutOperatorFields } from "../transcode/metrics";
import { loadOutputBaseUrl, withClientStoryboard, withOutputUrls } from "../transcode/outputs-report";
import { disposeRawAfterTranscode } from "../transcode/raw-retention";
import { deleteFailedFiles, deleteSupersededFiles, runNameOf } from "../transcode/run-files";
import { TranscodeRunnerName } from "../transcode/runner";
import { createRunner } from "../transcode/runners";
import { applyStatusEvent, firstReportedAt, isLateFailure } from "../transcode/status";
import type { WorkerApp } from "../types";

const webhooks = new Hono<WorkerApp>();

webhooks.post("/transcode", async (context) => {
	const handled = handleReport(context);
	// Also when the runner leaves without its answer: a container can be stopped as soon as its run ended.
	await inBackground(
		context,
		handled.catch(() => {}),
	);
	return handled;
});

async function handleReport(context: Context<WorkerApp>): Promise<Response> {
	// The transcode script sends the shared secret that the Worker injected into its env (see transcode.ts).
	// Without it anyone with a videoId could POST a fake `transcode.complete`. Fail-closed: with no secret
	// configured the webhook accepts nothing.
	const webhookSecret = context.env.TRANSCODE_WEBHOOK_SECRET;
	if (!webhookSecret) {
		return context.json(
			{ error: "TRANSCODE_WEBHOOK_SECRET is not configured on the Worker", code: "webhook_secret_missing" },
			503,
		);
	}
	if (!isTranscodeWebhookAuthorized(webhookSecret, context.req.header("Authorization"))) {
		return context.json({ error: "Unauthorized" }, 401);
	}

	const body = await context.req.json();

	// Every runner holds the same secret, so it only proves that a runner is talking. The ticket proves that this is the
	// one of this video: without it, whoever has the secret could end any other.
	const ticket = context.req.header(JOB_TICKET_HEADER);
	const job =
		typeof body.videoId === "string"
			? await verifyJobTicket(context.env.DELIVERY_SIGN_SECRET, ticket, body.videoId)
			: null;
	if (!job) {
		console.warn(`[transcode] refused a report for ${body.videoId}: its job ticket is missing or doesn't verify`);
		return context.json({ error: "The report doesn't carry its job's ticket", code: "job_ticket_invalid" }, 401);
	}
	// For the middlewares that run after the route.
	addRouteResult(context, { transcodeJob: job });
	// The launching scope's webhook, from the job ticket (the callback has no scope of its own). None named: this
	// request's.
	const resolvers = getPluginHooks(context).resolveWebhookTarget;
	const jobTarget = await readJobTarget(context.env, { videoId: body.videoId, ticket }, resolvers);
	const eventTarget = jobTarget === undefined ? {} : { target: jobTarget };

	if (body.event === "transcode.complete") {
		// The raw is retained unless the config asked to delete it on completion (`deleteOriginalOnSuccess`): only
		// after a successful transcode; a `transcode.failed` never touches it.
		const originalVersion = await verifyJobOriginalVersion(context.env.DELIVERY_SIGN_SECRET, ticket, body.videoId);
		const run = { videoId: body.videoId, ...(originalVersion ? { originalVersion } : {}) };
		const disposal = await disposeRawAfterTranscode(context, run, eventTarget);
		if (disposal === "deleted") addRouteResult(context, { originalDeleted: true });
		if (disposal === "retained") addRouteResult(context, { originalRetained: true });
		const location = await verifyJobLocation(context.env.DELIVERY_SIGN_SECRET, ticket, body.videoId);
		const published = await markTranscodeCompleted(context.env, body.videoId, location);
		if (published) await cleanUp(context, deleteSupersededFiles(context.env, published));
		await context.env.MEDIA_KV.put(
			`${KvPrefix.TRANSCODE_META}:${body.videoId}`,
			JSON.stringify({ duration: body.duration }),
			{ expirationTtl: KV_JOB_TTL_SECONDS },
		);
		const metrics = parseEncodeMetrics(body);
		if (metrics) logEncodeMetrics(body.videoId, metrics);
	}

	const tellRunner = async (isHandled: boolean) => {
		if (!ticket || !TERMINAL_EVENTS.has(body.event)) return;
		await createRunner(context.env)
			?.ended?.(job.videoId, ticket, isHandled)
			.catch((error) => console.error("[transcode] the runner didn't hear that its run ended:", error));
	};
	// Before the app hears of it: it may ask for another transcode right away, while the runner still waits for this answer.
	await tellRunner(false);

	if (await isLateFailure(context.env.MEDIA_KV, body, job)) {
		console.warn(`[transcode] ignored a failure of ${body.videoId}: that run, or a later one, had completed`);
		await tellRunner(true);
		return context.json({ received: true });
	}
	if (body.event === "transcode.failed" && createRunner(context.env)?.name === TranscodeRunnerName.CLOUDFLARE) {
		// There the report of a failure is the end of the run. With the others it may go on in another machine.
		const location = await verifyJobLocation(context.env.DELIVERY_SIGN_SECRET, ticket, body.videoId);
		if (location) await cleanUp(context, deleteFailedFiles(context.env, location, runNameOf(job.runId)));
	}

	// Job status (queued → running → completed | failed) for `GET /v1/transcode/:jobId`.
	await applyStatusEvent(context.env.MEDIA_KV, body, job);

	const webhookData = await getWebhookData(context.env.MEDIA_KV, body.videoId);

	// The encode measurement is the operator's (we log it above; a plugin reads it from the runner's body): the app
	// doesn't receive it, so its handler can validate strictly (reject unknown fields). The outputs of a preset (keys)
	// travel as stable URLs from the host that received the job.
	const outputBaseUrl = await loadOutputBaseUrl(context.env.MEDIA_KV, body.videoId, new URL(context.req.url).origin);
	const clientEvent = withClientStoryboard(withoutOperatorFields(withOutputUrls(body, outputBaseUrl)));

	const id = await reportEventId(job.runId, body);
	const isEnd = TERMINAL_EVENTS.has(body.event);
	const occurredAt = isEnd ? await firstReportedAt(context.env.MEDIA_KV, job.runId, body.event) : undefined;
	await forwardToClientWebhook(clientEvent, webhookData, {
		// Another message than the media webhook's envelope: both can go to the same URL.
		id: id.replace(/^evt_/, "msg_"),
		signingTarget: await signingTargetFor(context, jobTarget),
	});
	// Also to the media webhook, when it opted in to the event's type.
	if (isMediaEvent(clientEvent)) await emitProcessingEvent(context, clientEvent, { ...eventTarget, id, occurredAt });

	await tellRunner(true);
	return context.json({ received: true });
}

/** Deletes files that nobody asks for. What couldn't be deleted only takes up space until the next transcode. */
function cleanUp(context: Context<WorkerApp>, cleaning: Promise<void>): Promise<void> {
	return inBackground(
		context,
		cleaning.catch((error) => console.error("[transcode] couldn't delete files that are no longer used:", error)),
	);
}

const TERMINAL_EVENTS = new Set<unknown>([MediaEventName.TRANSCODE_COMPLETE, MediaEventName.TRANSCODE_FAILED]);

/**
 * The id of the event a runner's report becomes. The runner sends a report again when it got no answer, and the app must
 * be able to tell that it's the same event: a run ends once, and any other report is the same when it says the same.
 */
async function reportEventId(runId: string, report: { event?: unknown }): Promise<string> {
	const said = TERMINAL_EVENTS.has(report.event) ? report.event : JSON.stringify(report);
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${runId}\n${said}`));
	const hex = Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
	return `evt_${hex}`;
}

const PROCESSING_EVENTS = new Set<string>(Object.values(MediaEventName));

const isMediaEvent = (event: unknown): event is MediaEvent =>
	typeof event === "object" &&
	event !== null &&
	PROCESSING_EVENTS.has((event as { event?: unknown }).event as string) &&
	typeof (event as { videoId?: unknown }).videoId === "string";

/** Client webhook of a video: its URL and the bearer sent with it (`""` = no `Authorization`). */
export interface WebhookData {
	url: string;
	credential: string;
}

/** KV key of the client webhook stored for a video (the runner's callbacks carry nothing else to find it). */
export function clientWebhookKvKey(videoId: string): string {
	return `${KvPrefix.CAPTION_JOB}:webhook:${videoId}`;
}

/** Client webhook of the request: its `callbackUrl` with the scope's callback credential. */
export function clientWebhookFor(scope: RequestState, url: string): WebhookData {
	return { url, credential: scope.webhookCredential ?? scope.runnerCredential ?? "" };
}

async function getWebhookData(kv: KVNamespace, videoId: string): Promise<WebhookData | null> {
	const raw = await kv.get(clientWebhookKvKey(videoId));
	if (!raw) return null;

	try {
		const stored = JSON.parse(raw) as Partial<WebhookData>;
		if (typeof stored.url !== "string") return null;
		return { url: stored.url, credential: typeof stored.credential === "string" ? stored.credential : "" };
	} catch {
		return { url: raw, credential: "" };
	}
}

/**
 * Headers of a callback: its bearer when it has one, and a Standard Webhooks signature with the secrets of the job's
 * webhook when there is one (the same secret its media events are signed with). The bearer stays for receivers that
 * check it; a plugin that sets `webhookCredential: ""` leaves the signature as the only credential.
 */
async function callbackHeaders(
	body: string,
	{ credential, id, signingTarget }: { credential: string; id: string; signingTarget: WebhookTarget | null },
): Promise<Record<string, string>> {
	const signature = signingTarget ? await signWebhook({ id, payload: body, secret: signingTarget.secrets }) : {};
	return {
		"Content-Type": "application/json",
		...(credential ? { Authorization: `Bearer ${credential}` } : {}),
		...signature,
	};
}

/** Posts a job's event to its `callbackUrl`, signed when the job has a webhook (`signingTarget`), as the message `id`. */
async function forwardToClientWebhook(
	event: unknown,
	webhookData: WebhookData | null,
	{ id = `msg_${crypto.randomUUID()}`, signingTarget }: { id?: string; signingTarget: WebhookTarget | null },
): Promise<void> {
	if (!webhookData?.url) return;

	try {
		const body = JSON.stringify(event);
		const response = await fetch(webhookData.url, {
			method: "POST",
			headers: await callbackHeaders(body, { credential: webhookData.credential, id, signingTarget }),
			body,
		});

		if (!response.ok) {
			const responseBody = await response.text();
			console.error("[webhook] forward failed:", response.status, webhookData.url, responseBody);
		}
	} catch (err) {
		console.error("[webhook] forward error:", webhookData.url, err);
	}
}

export { forwardToClientWebhook, getWebhookData, webhooks };
