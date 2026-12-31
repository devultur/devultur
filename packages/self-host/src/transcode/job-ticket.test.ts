import type { MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";
import { signViewerToken, verifyViewerToken } from "../helpers";
import { WORKER_SECRETS, withWorkerAuth, workerWithMiddleware } from "../plugins/worker-secret-auth-test-env";
import { updateRequestState, type WebhookConfig } from "../request-state";
import { getRouteResult, type RouteResult } from "../route-result";
import type { TranscodeContainerNamespace } from "./cloudflare";
import { JOB_TICKET_HEADER, signJobTicket, verifyJobTicket, verifyJobWebhookScope } from "./job-ticket";
import { buildScript } from "./script";

const SECRET = "delivery";
const RAW_KEY = "public/video/vid1/raw/clip.mp4";

describe("job ticket", () => {
	it("round-trips the video, a run id per launch, the launch time and the plugin context", async () => {
		const launchSecondMs = Math.floor(Date.now() / 1000) * 1000;
		const nowMs = launchSecondMs + 500;
		const { ticket, run } = await signJobTicket(SECRET, { videoId: "vid1", context: { owner: "a" } }, nowMs);
		expect(await verifyJobTicket(SECRET, ticket, "vid1")).toEqual({
			runId: run.runId,
			videoId: "vid1",
			startedAt: launchSecondMs,
			context: { owner: "a" },
		});
		const again = await signJobTicket(SECRET, { videoId: "vid1" }, nowMs);
		expect(again.run.runId).not.toBe(run.runId);
		expect(run.startedAt).toBe(launchSecondMs);
	});

	it.each(["año 1", "視頻"])("is good for a video with any letter in its id: %s", async (videoId) => {
		const context = { file: `${videoId}.mp4` };
		const { ticket } = await signJobTicket(SECRET, { videoId, context });
		expect(await verifyJobTicket(SECRET, ticket, videoId)).toMatchObject({ videoId, context });
	});

	it("carries the launch's webhook scope: a scope, none, or nothing on a ticket signed before the claim", async () => {
		const withScope = await signJobTicket(SECRET, { videoId: "vid1", webhookScope: "project:1:live" });
		const without = await signJobTicket(SECRET, { videoId: "vid1", webhookScope: null });
		const older = await signJobTicket(SECRET, { videoId: "vid1" });

		expect(await verifyJobWebhookScope(SECRET, withScope.ticket, "vid1")).toBe("project:1:live");
		expect(await verifyJobWebhookScope(SECRET, without.ticket, "vid1")).toBeNull();
		expect(await verifyJobWebhookScope(SECRET, older.ticket, "vid1")).toBeUndefined();
		expect(await verifyJobWebhookScope(SECRET, withScope.ticket, "vid2")).toBeUndefined();
		expect(await verifyJobWebhookScope("another-secret", withScope.ticket, "vid1")).toBeUndefined();
	});

	it("rejects a missing, altered, foreign-key or other-video ticket", async () => {
		const { ticket } = await signJobTicket(SECRET, { videoId: "vid1", context: { owner: "a" } });
		const [header, , signature] = ticket.split(".");
		const forgedPayload = btoa(
			JSON.stringify({ typ: "transcode-job", sub: "vid1", jti: "x", iat: 1, context: { owner: "b" } }),
		)
			.replace(/=+$/, "")
			.replace(/\+/g, "-")
			.replace(/\//g, "_");
		expect(await verifyJobTicket(SECRET, undefined, "vid1")).toBeNull();
		expect(await verifyJobTicket(SECRET, `${header}.${forgedPayload}.${signature}`, "vid1")).toBeNull();
		expect(await verifyJobTicket("other-secret", ticket, "vid1")).toBeNull();
		expect(await verifyJobTicket(SECRET, ticket, "vid2")).toBeNull();
	});

	it("is never a valid viewer token under the delivery secret", async () => {
		const { ticket } = await signJobTicket(SECRET, { videoId: "vid1" });
		expect(await verifyViewerToken(ticket, SECRET)).toBeNull();
	});

	it("rejects an expired ticket", async () => {
		const { ticket } = await signJobTicket(SECRET, { videoId: "vid1" }, Date.now() - 3 * 24 * 60 * 60 * 1000);
		expect(await verifyJobTicket(SECRET, ticket, "vid1")).toBeNull();
	});

	it("is sent by the script on every callback", () => {
		const script = buildScript({
			videoId: "vid1",
			maxResolution: "720p" as never,
			outputPrefix: "public/video/vid1/hls/",
			thumbnailKey: "public/video/vid1/thumbnails/thumbnail.jpg",
		});
		const callbacks = script.split("\n").filter((line) => line.includes('"$CALLBACK_URL"'));
		expect(callbacks.length).toBeGreaterThan(0);
		for (const line of callbacks) expect(line).toContain(`-H "${JOB_TICKET_HEADER}: $JOB_TICKET"`);
	});
});

describe("job ticket through the Worker", () => {
	function setup(options: { webhooks?: WebhookConfig } = {}) {
		const launches: Array<{ env: Record<string, string> }> = [];
		const facts: RouteResult[] = [];
		const namespace: TranscodeContainerNamespace = {
			idFromName: (name) => name as unknown as DurableObjectId,
			get: () => ({
				launch: async (request) => {
					launches.push(request);
					return { alreadyRunning: false };
				},
				cancel: async () => {},
			}),
		};
		const kv = new Map<string, string>();
		const env = {
			...WORKER_SECRETS,
			TRANSCODE_RUNNER: "cloudflare",
			TRANSCODE_CONTAINER: namespace,
			DELIVERY_SIGN_SECRET: SECRET,
			MEDIA_BUCKET: {
				head: async () => ({ size: 10, customMetadata: {} }),
				get: async () => null,
				put: async () => ({}),
			},
			MEDIA_KV: {
				get: async (key: string, type?: string) => {
					const value = kv.get(key) ?? null;
					return type === "json" && value ? JSON.parse(value) : value;
				},
				put: async (key: string, value: string) => void kv.set(key, value),
				delete: async (key: string) => void kv.delete(key),
			},
		};
		const stampAndCapture: MiddlewareHandler = async (context, next) => {
			updateRequestState(context, {
				context: { owner: "acme" },
				...(options.webhooks ? { config: { webhooks: options.webhooks } } : {}),
			});
			await next();
			facts.push(getRouteResult(context));
		};
		const app = workerWithMiddleware(stampAndCapture);
		const send = (path: string, init?: RequestInit) =>
			app.request(`https://media.example${path}`, withWorkerAuth(init), env as never, { waitUntil() {} } as never);
		return { send, launches, facts, kv };
	}

	it.each([
		"transcode.started",
		"transcode.complete",
		"transcode.failed",
	])("hands the runner a ticket with the plugin context, and publishes the job of a %s that echoes it", async (event) => {
		const { send, launches, facts } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		const ticket = launches[0]?.env.JOB_TICKET;
		expect(ticket).toBeTruthy();

		const res = await send("/v1/webhooks/transcode", {
			method: "POST",
			body: JSON.stringify({ event, videoId: "vid1", duration: 10 }),
			headers: { [JOB_TICKET_HEADER]: ticket as string },
		});
		expect(res.status).toBe(200);
		expect(facts.at(-1)?.transcodeJob).toMatchObject({ videoId: "vid1", context: { owner: "acme" } });
	});

	it("signs the launching request's webhook scope into the ticket and keeps no record of it per video", async () => {
		const webhooks = { scope: "acme-hooks", url: "https://hooks.example.com/media", secret: "whsec_c2NvcGU=" };
		const { send, launches, kv } = setup({ webhooks });

		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });

		expect(await verifyJobWebhookScope(SECRET, launches[0]?.env.JOB_TICKET, "vid1")).toBe("acme-hooks");
		expect([...kv.keys()].filter((key) => key.startsWith("webhook-target:"))).toEqual([]);
	});

	it("refuses a report without the ticket of its video, and changes nothing", async () => {
		const { send, launches, facts, kv } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		const before = new Map(kv);
		const report = async (event: string, videoId: string, ticket?: string) => {
			const response = await send("/v1/webhooks/transcode", {
				method: "POST",
				body: JSON.stringify({ event, videoId, duration: 10 }),
				headers: ticket ? { [JOB_TICKET_HEADER]: ticket } : {},
			});
			return [response.status, ((await response.json()) as { code?: string }).code];
		};

		const ofAnother = (await signJobTicket(SECRET, { videoId: "vid2" })).ticket;
		const forged = (await signJobTicket("guess", { videoId: "vid1" })).ticket;
		const refused = [401, "job_ticket_invalid"];
		for (const event of ["transcode.complete", "transcode.failed", "transcode.progress"]) {
			for (const ticket of [undefined, ofAnother, forged]) expect(await report(event, "vid1", ticket)).toEqual(refused);
		}
		expect(await report("transcode.complete", "vid2", launches[0]?.env.JOB_TICKET)).toEqual(refused);
		expect(kv).toEqual(before);
		expect(facts.at(-1)?.transcodeJob).toBeUndefined();
	});
});

it("rejects a legacy job ticket instead of silently dropping its plugin context", async () => {
	const now = Math.floor(Date.now() / 1000);
	const ticket = await signViewerToken(
		{ typ: "transcode-job", sub: "vid1", jti: "job", iat: now, exp: now + 60, ctx: { owner: "a" } },
		`${SECRET}:transcode-job-ticket`,
	);
	expect(await verifyJobTicket(SECRET, ticket, "vid1")).toBeNull();
});
