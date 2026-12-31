// The events of a download link. The request that redeems it carries no credential and no scope, so the link keeps the
// scope of the webhook of whoever created it, when that webhook takes these events. It's resolved again when there's
// something to tell: a link created before the webhook was turned off sends nothing.
import {
	createWebhookEvent,
	type DownloadEvent,
	DownloadEventName,
	type DownloadEventType,
	type DownloadRejection,
	type WebhookEventOf,
} from "@devultur/core";
import type { Context } from "hono";
import { type DownloadLinkRecord, linkInfoOf } from "../download-link";
import { getPluginHooks } from "../plugin-hooks";
import { addRouteResult } from "../route-result";
import type { WorkerApp } from "../types";
import { deliverMediaEvents, enqueue, webhookTargetFor } from "./emit";
import { mediaOfKey } from "./media-key";
import { type BodyOutcome, settledBody } from "./settled-body";
import { webhookTargetOfScope } from "./target";

type WorkerContext = Context<WorkerApp>;

const DOWNLOAD_EVENTS = new Set<string>(Object.values(DownloadEventName));

/** The scope a new link keeps: its creator's webhook, when it takes download events. */
export function downloadWebhookScope(context: WorkerContext): string | undefined {
	const target = webhookTargetFor(context);
	return target?.events.some((type) => DOWNLOAD_EVENTS.has(type)) ? target.scope : undefined;
}

/** A redeemed or refused link. */
export interface ReportedLink {
	id: string;
	record: DownloadLinkRecord;
}

/**
 * Runs `task` after the response. Not `inBackground`, which without an execution context waits for the task: this one
 * waits for the client to read the response.
 */
function afterResponse(context: WorkerContext, task: Promise<void>): void {
	const logged = task.catch((error) => console.error("[media-webhook] download events not sent:", error));
	try {
		context.executionCtx.waitUntil(logged);
	} catch {}
}

function dataOf({ id, record }: ReportedLink) {
	const media = mediaOfKey(record.key);
	if (!media) return null;
	const { mediaId, kind, visibility } = media;
	const { maxUses, metadata, grantId } = record;
	const link = { id, maxUses, ...(metadata ? { metadata } : {}), ...(grantId ? { grantId } : {}) };
	return { key: record.key, mediaId, kind, visibility, link };
}

type EventSender = (event: DownloadEvent) => Promise<unknown>;

/**
 * Hands an event to the webhook its scope resolves to now. When that can't be known (a plugin's database is down), the
 * event waits in the queue, whose consumer resolves the scope again: a use of the link happens only once.
 */
async function senderOf(context: WorkerContext, scope: string): Promise<EventSender> {
	const { resolveWebhookTarget, onMediaEvent } = getPluginHooks(context);
	try {
		const target = await webhookTargetOfScope(context.env, scope, resolveWebhookTarget);
		return async (event) => target && deliverMediaEvents(context, [event], target);
	} catch (error) {
		const queue = context.env.WEBHOOK_QUEUE;
		if (!queue || onMediaEvent.length > 0) throw error;
		console.error(`[media-webhook] scope ${scope} didn't resolve: its download events wait in the queue`, error);
		return async (event) => {
			const refused = await enqueue(queue, scope, [event]);
			if (refused.events.length > 0) throw refused.error;
		};
	}
}

/** Sends the events of one link, one at a time and in order. */
async function reporterOf(context: WorkerContext, scope: string) {
	const send = await senderOf(context, scope);
	return async <Type extends DownloadEventType>(type: Type, data: WebhookEventOf<Type>["data"], at: Date) => {
		await send(createWebhookEvent(type, data, at) as DownloadEvent);
	};
}

/** The bytes a `206` carries, from its `Content-Range` (`bytes 0-99/200`). */
function rangeOf(response: Response) {
	const match = response.status === 206 && /^bytes (\d+)-(\d+)\//.exec(response.headers.get("Content-Range") ?? "");
	return match ? { range: { start: Number(match[1]), end: Number(match[2]) } } : {};
}

/** Reports that `link` gave no file. */
export function reportRejection(context: WorkerContext, link: ReportedLink, reason: DownloadRejection): void {
	addRouteResult(context, { refusedLink: linkInfoOf(link.record) });
	const { webhookScope } = link.record;
	const data = dataOf(link);
	if (!webhookScope || !data) return;
	const at = new Date();
	const send = async () =>
		(await reporterOf(context, webhookScope))(DownloadEventName.REJECTED, { ...data, reason }, at);
	afterResponse(context, send());
}

/**
 * Reports the download that `response` carries, now that it starts and when it ends. Returns the response to send:
 * the same one, unless somebody has to be told how it ended.
 */
export function reportDownload(
	context: WorkerContext,
	link: ReportedLink,
	{ response, size, isFromR2 }: { response: Response; size: number; isFromR2: boolean },
): Response {
	const { webhookScope, uses } = link.record;
	const data = dataOf(link);
	if (response.status !== 200 && response.status !== 206) {
		reportRejection(context, link, "not_served");
		return response;
	}
	if (!webhookScope || !data) return response;
	const length = Number(response.headers.get("Content-Length") ?? size);
	const watched = response.body
		? settledBody(response.body, { length, isFromR2 })
		: { body: null, settled: Promise.resolve<BodyOutcome>({ isComplete: true, bytesSent: 0 }) };
	const started = { ...data, use: uses, size, ...rangeOf(response) };
	const startedAt = new Date();
	const send = async () => {
		const report = await reporterOf(context, webhookScope);
		await report(DownloadEventName.STARTED, started, startedAt);
		const outcome = await watched.settled;
		await report(DownloadEventName.FINISHED, { ...started, ...outcome }, new Date());
	};
	addRouteResult(context, { deliveredLink: watched.settled });
	afterResponse(context, send());
	return new Response(watched.body, response);
}
