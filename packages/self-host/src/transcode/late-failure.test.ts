// Only the state of the video now is passed on: a run's crash notice can arrive when the video is already transcoded.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WORKER_SECRETS, withWorkerAuth, workerWithMiddleware } from "../plugins/worker-secret-auth-test-env";
import { clientWebhookKvKey } from "../routes/webhooks";
import { JOB_TICKET_HEADER, signJobTicket } from "./job-ticket";
import { applyStatusEvent, readStatus, writeQueuedStatus } from "./status";

const SIGN_SECRET = "delivery";
const VIDEO_ID = "vid1";
const LAUNCHED_AT = Date.UTC(2026, 11, 24, 10);
const MINUTE_MS = 60_000;

let forwarded: string[];

beforeEach(() => {
	forwarded = [];
	vi.useFakeTimers({ now: LAUNCHED_AT });
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
		forwarded.push(JSON.parse(String(init.body)).event);
		return new Response(null, { status: 204 });
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function setup() {
	const entries = new Map<string, string>();
	const kv = {
		get: async (key: string, type?: string) => {
			const value = entries.get(key) ?? null;
			return value !== null && type === "json" ? JSON.parse(value) : value;
		},
		put: async (key: string, value: string) => void entries.set(key, value),
		delete: async (key: string) => void entries.delete(key),
	} as unknown as KVNamespace;
	entries.set(clientWebhookKvKey(VIDEO_ID), "https://app.example.com/hooks");
	const bucket = { head: async () => null, get: async () => null, list: async () => ({ objects: [] }) };
	const env = { ...WORKER_SECRETS, DELIVERY_SIGN_SECRET: SIGN_SECRET, MEDIA_KV: kv, MEDIA_BUCKET: bucket };
	const app = workerWithMiddleware(async (_context, next) => next());

	/** A launch now, and what its runner reports later. */
	async function launch() {
		const { ticket, run } = await signJobTicket(SIGN_SECRET, { videoId: VIDEO_ID });
		await writeQueuedStatus(kv, VIDEO_ID, { jobRef: crypto.randomUUID(), runner: "container", run });
		return async (event: string) => {
			const init = withWorkerAuth({
				method: "POST",
				body: JSON.stringify({ event, videoId: VIDEO_ID, duration: 10 }),
				headers: { [JOB_TICKET_HEADER]: ticket },
			});
			const response = await app.request("https://media.example/v1/webhooks/transcode", init, env as never);
			expect(response.status).toBe(200);
		};
	}
	return { kv, launch, status: async () => (await readStatus(kv, VIDEO_ID))?.status };
}

it("doesn't pass on the crash notice of a run that had already completed", async () => {
	const { launch, status } = await setup();
	const report = await launch();
	vi.advanceTimersByTime(MINUTE_MS);
	await report("transcode.complete");
	vi.advanceTimersByTime(MINUTE_MS);
	await report("transcode.failed");

	expect(forwarded).toEqual(["transcode.complete"]);
	expect(await status()).toBe("completed");
});

it("passes on the failure of a run launched after the last completion", async () => {
	const { launch } = await setup();
	const first = await launch();
	vi.advanceTimersByTime(MINUTE_MS);
	await first("transcode.complete");
	vi.advanceTimersByTime(MINUTE_MS);
	const second = await launch();
	await second("transcode.failed");

	expect(forwarded).toEqual(["transcode.complete", "transcode.failed"]);
});

it("passes on the first failure, and the completion of a retry", async () => {
	const { launch } = await setup();
	const report = await launch();
	await report("transcode.failed");
	const retry = await launch();
	await retry("transcode.complete");

	expect(forwarded).toEqual(["transcode.failed", "transcode.complete"]);
});

it("passes on the failure of a later run that overlapped the one that completed", async () => {
	const { launch } = await setup();
	const first = await launch();
	vi.advanceTimersByTime(MINUTE_MS);
	const second = await launch();
	await first("transcode.complete");
	vi.advanceTimersByTime(MINUTE_MS);
	await second("transcode.failed");
	await first("transcode.failed");

	expect(forwarded).toEqual(["transcode.complete", "transcode.failed"]);
});

it("tells two runs of the same second apart", async () => {
	const { launch } = await setup();
	const first = await launch();
	await first("transcode.complete");
	const second = await launch();
	await first("transcode.failed");
	await second("transcode.failed");

	expect(forwarded).toEqual(["transcode.complete", "transcode.failed"]);
});

it("keeps the status of the run launched last when an earlier one reports", async () => {
	const { launch, status } = await setup();
	const first = await launch();
	vi.advanceTimersByTime(MINUTE_MS);
	const second = await launch();
	await second("transcode.started");
	await first("transcode.failed");
	expect(await status()).toBe("running");
	await first("transcode.complete");
	expect(await status()).toBe("running");
	await second("transcode.complete");
	expect(await status()).toBe("completed");
});

it("doesn't go back to queued when the run reported before its launch was written", async () => {
	const { kv, status } = await setup();
	const run = { runId: "run-1", startedAt: LAUNCHED_AT };
	const job = { jobRef: "job-0", runner: "container" };
	await writeQueuedStatus(kv, VIDEO_ID, { ...job, run: { runId: "run-0", startedAt: LAUNCHED_AT - MINUTE_MS } });
	await applyStatusEvent(kv, { event: "transcode.failed" }, { videoId: VIDEO_ID, ...run });
	await writeQueuedStatus(kv, VIDEO_ID, { ...job, run });
	expect(await status()).toBe("failed");
});

it("records the failure of the last run although KV still answers the record of the one before", async () => {
	const { kv, status } = await setup();
	const job = { jobRef: "job-0", runner: "container" };
	const before = { runId: "run-0", startedAt: LAUNCHED_AT - MINUTE_MS };
	await writeQueuedStatus(kv, VIDEO_ID, { ...job, run: before });
	await applyStatusEvent(kv, { event: "transcode.complete" }, { videoId: VIDEO_ID, ...before });
	const last = { videoId: VIDEO_ID, runId: "run-1", startedAt: LAUNCHED_AT };
	await applyStatusEvent(kv, { event: "transcode.failed" }, last);
	expect(await status()).toBe("failed");
	// And the launch of the one before, written late, changes nothing.
	await writeQueuedStatus(kv, VIDEO_ID, { ...job, run: before });
	expect(await status()).toBe("failed");
});
