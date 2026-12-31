import { afterEach, describe, expect, it, vi } from "vitest";
import { isServiceToken, KvPrefix, verifyViewerToken } from "../helpers";
import { createWorker } from "../index";
import { lockedFixture, RAW_KEY as PRIVATE_RAW_KEY } from "../object-lock/worker-fixture";
import { jobReport, WORKER_SECRETS, withWorkerAuth } from "../plugins/worker-secret-auth-test-env";
import type { ContainerLaunchRequest, TranscodeContainerNamespace } from "../transcode/cloudflare";

// POST /v1/transcode launches on the chosen runner, and GET /:jobId responds with the state the script's
// webhooks write (not the state of the provider's machine).
const RAW_KEY = "public/video/vid1/raw/clip.mp4";

function recordedLaunches(launchError?: Error) {
	const launches: ContainerLaunchRequest[] = [];
	let runningTicket: string | undefined;
	const namespace: TranscodeContainerNamespace = {
		idFromName: (name) => name as unknown as DurableObjectId,
		get: () => ({
			launch: async (request) => {
				if (launchError) throw launchError;
				launches.push(request);
				return runningTicket ? { alreadyRunning: true, ticket: runningTicket } : { alreadyRunning: false };
			},
			cancel: async () => {},
		}),
	};
	/** From now on, the container answers that the run of this ticket goes on. */
	const keepRun = (ticket: string | undefined) => {
		runningTicket = ticket;
	};
	return { launches, namespace, keepRun };
}

function setup(options: { launchError?: Error } = {}) {
	const kv = new Map<string, string>();
	const { launches, namespace, keepRun } = recordedLaunches(options.launchError);
	const env = {
		...WORKER_SECRETS,
		TRANSCODE_RUNNER: "cloudflare",
		TRANSCODE_CONTAINER: namespace,
		DELIVERY_SIGN_SECRET: "delivery",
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
	const app = createWorker();
	const send = (path: string, init?: RequestInit) =>
		app.request(`https://media.example${path}`, withWorkerAuth(init), env as never, { waitUntil() {} } as never);
	const webhook = async (event: Record<string, unknown>) =>
		send("/v1/webhooks/transcode", await jobReport({ videoId: "vid1", ...event }, env.DELIVERY_SIGN_SECRET));
	return { send, webhook, launches, kv, keepRun };
}

afterEach(() => vi.restoreAllMocks());

describe("transcode through a runner", () => {
	it("launches on the configured runner and tags the job with its name and vCPU", async () => {
		const { send, launches } = setup();
		const res = await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ jobId: "cf-vid1", videoId: "vid1", status: "queued" });
		expect(launches[0]?.env).toMatchObject({
			VIDEO_ID: "vid1",
			INPUT_KEY: RAW_KEY,
			CALLBACK_URL: "https://media.example/v1/webhooks/transcode",
			TRANSCODE_RUNNER: "cloudflare",
			TRANSCODE_CPUS: "4",
		});
		expect(launches[0]?.env.TRANSCODE_SCRIPT_B64).toBeTruthy();
	});

	it.each([
		"$(id)",
		"`id`",
		'a"b',
		"a\\b",
		"a\nb",
		"a b",
		"a;b",
		"..",
		".",
	])("refuses an id that the runner's shell would interpret, and launches nothing: %j", async (id) => {
		const { send, launches, kv } = setup();
		for (const key of [`public/video/${id}/raw/clip.mp4`, `private/file/${id}/clip.mp4`, `video/${id}/raw/clip.mp4`]) {
			const response = await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key }) });
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({ code: "invalid_key" });
		}
		expect([launches.length, kv.size]).toEqual([0, 0]);
	});

	it.each(["intro_1", "class.2026"])("launches the id %s", async (id) => {
		const { send, launches } = setup();
		const key = `public/video/${id}/raw/clip.mp4`;
		expect((await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key }) })).status).toBe(200);
		expect(launches[0]?.env.VIDEO_ID).toBe(id);
	});

	it("hands the machine a signed service token typed as `transcode`", async () => {
		const { send, launches } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		const payload = await verifyViewerToken(launches[0]?.env.DOWNLOAD_TOKEN, "delivery");
		expect(payload).toMatchObject({ sub: "transcode:vid1", typ: "transcode" });
		expect(isServiceToken(payload)).toBe(true);
		// The job reads the original until its end, which can be hours later.
		expect(Number(payload?.exp) - Number(payload?.iat)).toBe(24 * 60 * 60);
	});

	it.each([
		PRIVATE_RAW_KEY,
		// Written with a direct PUT, or copied into the bucket: an upload URL cleans the name.
		"private/video/vid9/raw/clip (1).mp4",
		"private/video/vid9/raw/vidéo+b.mp4",
		"video/vid9/raw/clip.mp4",
	])("hands the machine a token that reads its own video and no other private file: %s", async (rawKey) => {
		const { launches, namespace } = recordedLaunches();
		const { app, env, executionCtx, send, mediaBucket } = lockedFixture();
		Object.assign(env, { TRANSCODE_RUNNER: "cloudflare", TRANSCODE_CONTAINER: namespace });
		const otherFiles = ["private/file/doc1/contract.pdf", "private/video/vid2/raw/clip.mp4"];
		for (const key of [rawKey, ...otherFiles]) {
			mediaBucket.objects.set(key, { bytes: new Uint8Array(4), httpMetadata: {}, customMetadata: {} });
		}
		const launched = await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: rawKey }) });
		expect(launched.status).toBe(200);

		const headers = { Authorization: `Bearer ${launches[0]?.env.DOWNLOAD_TOKEN}` };
		const statusOf = async (key: string) =>
			(await app.request(`https://media.example/v1/media/${key}`, { headers }, env as never, executionCtx as never))
				.status;
		expect(await statusOf(encodeURI(rawKey))).toBe(200);
		for (const key of otherFiles) expect(await statusOf(key)).toBe(403);
	});

	it("reports an unknown TRANSCODE_RUNNER instead of guessing", async () => {
		const res = await createWorker().request(
			"https://media.example/v1/transcode",
			withWorkerAuth({ method: "POST", body: JSON.stringify({ key: RAW_KEY }) }),
			{
				...WORKER_SECRETS,
				TRANSCODE_RUNNER: "lambda",
				DELIVERY_SIGN_SECRET: "d",
				MEDIA_BUCKET: {
					head: async () => ({ size: 1, customMetadata: {} }),
					get: async () => null,
					put: async () => ({}),
				},
				MEDIA_KV: { get: async () => null, put: async () => {} },
			} as never,
		);
		expect(res.status).toBe(500);
		expect(await res.json()).toEqual({ error: "Invalid TRANSCODE_RUNNER", code: "transcode_not_configured" });
	});

	it("returns a stable code and keeps the provider's error out of the response", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const vendorBody = "upstream capacity error: no machines available in region";
		const { send } = setup({ launchError: new Error(vendorBody) });
		const res = await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });

		expect(res.status).toBe(503);
		const text = await res.text();
		expect(text).not.toContain(vendorBody);
		expect(JSON.parse(text)).toEqual({
			error: "Failed to start transcode container",
			code: "transcode_runner_unavailable",
		});
		expect(errorSpy.mock.calls.flat().join(" ")).toContain(vendorBody);
	});

	it("walks queued → running → failed from the script webhooks", async () => {
		const { send, webhook } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		const status = async () => (await send("/v1/transcode/cf-vid1")).json();

		expect(await status()).toEqual({ jobId: "cf-vid1", status: "queued" });
		await webhook({ event: "transcode.progress", phase: "downloading", currentSegment: 0, totalSegments: 100 });
		expect(await status()).toEqual({ jobId: "cf-vid1", status: "running" });
		await webhook({ event: "transcode.failed", error: "boom", reason: "unsupported_codec", retriable: false });
		expect(await status()).toEqual({
			jobId: "cf-vid1",
			status: "failed",
			error: "boom",
			reason: "unsupported_codec",
			retriable: false,
		});
	});

	it("writes the status of the run that goes on, when the request that launched it couldn't", async () => {
		const { send, kv, launches, keepRun } = setup();
		const ask = () => send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		await ask();
		const { run } = JSON.parse(kv.get(`${KvPrefix.TRANSCODE_STATUS}:vid1`) ?? "{}");
		kv.delete(`${KvPrefix.TRANSCODE_STATUS}:vid1`);
		keepRun(launches[0]?.env.JOB_TICKET);
		expect((await ask()).status).toBe(200);
		expect(JSON.parse(kv.get(`${KvPrefix.TRANSCODE_STATUS}:vid1`) ?? "{}")).toMatchObject({ status: "queued", run });
	});

	it("reports completed with duration and output keys, and a late failure does not override it", async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		const { send, webhook } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		await webhook({ event: "transcode.complete", duration: 42, encodeSeconds: 10, cpus: 4 });
		await webhook({ event: "transcode.failed", error: "container stopped" });

		expect(await (await send("/v1/transcode/cf-vid1")).json()).toEqual({
			jobId: "cf-vid1",
			status: "completed",
			duration: 42,
			playlistUrl: "public/video/vid1/hls/playlist.m3u8",
			thumbnailKey: "public/video/vid1/thumbnails/thumbnail.jpg",
		});
	});

	it("has the duration as soon as it's completed, although KV still answers that its own entry doesn't exist", async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		const { send, webhook, kv } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		await webhook({ event: "transcode.complete", duration: 42 });
		// Whoever was polling read it before the end, and KV remembers for a minute that there was nothing.
		expect(kv.delete(`${KvPrefix.TRANSCODE_META}:vid1`)).toBe(true);
		const status = async () => (await send("/v1/transcode/cf-vid1")).json();
		expect(await status()).toMatchObject({ status: "completed", duration: 42 });
		// Or it still has the entry of the transcode before this one.
		kv.set(`${KvPrefix.TRANSCODE_META}:vid1`, JSON.stringify({ duration: 7 }));
		expect(await status()).toMatchObject({ status: "completed", duration: 42 });
	});

	it("answers the duration of the last of two transcodes that overlapped", async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		const { send, webhook } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		await webhook({ event: "transcode.complete", duration: 60 });
		await webhook({ event: "transcode.complete", duration: 30 });
		expect(await (await send("/v1/transcode/cf-vid1")).json()).toMatchObject({ status: "completed", duration: 30 });
	});

	it("still finds the duration of a job that ended before its record had it", async () => {
		const { send, kv } = setup();
		await send("/v1/transcode", { method: "POST", body: JSON.stringify({ key: RAW_KEY }) });
		const record = JSON.parse(kv.get(`${KvPrefix.TRANSCODE_STATUS}:vid1`) ?? "");
		kv.set(`${KvPrefix.TRANSCODE_STATUS}:vid1`, JSON.stringify({ ...record, status: "completed" }));
		kv.set(`${KvPrefix.TRANSCODE_META}:vid1`, JSON.stringify({ duration: 42 }));
		expect(await (await send("/v1/transcode/cf-vid1")).json()).toMatchObject({ status: "completed", duration: 42 });
	});

	it("404s an unknown job", async () => {
		const { send } = setup();
		expect((await send("/v1/transcode/nope")).status).toBe(404);
	});
});
