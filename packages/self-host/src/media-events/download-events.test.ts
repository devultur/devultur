import { type DownloadEvent, type DownloadFinishedEvent, isDownloadEvent, isMediaLifecycleEvent } from "@devultur/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportsWorker } from "../exports-test-harness";

// Whoever creates a link hears when it's used, how the download ended and when it's turned down.
const KEY = "private/file/f1/statement.pdf";
const SIZE = 300_000;
const METADATA = { orderId: "order-7", customerId: "customer-3" };
const ALL_EVENTS = "download.started,download.finished,download.rejected";

let received: DownloadEvent[];

beforeEach(() => {
	received = [];
	vi.spyOn(console, "log").mockImplementation(() => {});
	vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
		received.push(JSON.parse(String(init.body)));
		return new Response(null, { status: 204 });
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

type Worker = ReturnType<typeof exportsWorker>;

function workerWith(events: string | undefined = ALL_EVENTS): Worker {
	const worker = exportsWorker();
	Object.assign(worker.env, {
		MEDIA_WEBHOOK_URL: "https://hooks.example.com/media",
		MEDIA_WEBHOOK_SECRET: "whsec_bWVkaWEtZXZlbnRzLXRlc3Qtc2VjcmV0",
		MEDIA_WEBHOOK_EVENTS: events,
	});
	const stored = { bytes: new Uint8Array(SIZE).fill(1), httpMetadata: {}, customMetadata: {} };
	worker.mediaBucket.objects.set(`prefix-a/${KEY}`, stored);
	return worker;
}

async function createLink(worker: Worker, options: Record<string, unknown> = {}) {
	const response = await worker.postJson("/v1/token/download", { key: KEY, metadata: METADATA, ...options });
	expect(response.status).toBe(200);
	const link = (await response.json()) as { id: string; url: string };
	return { id: link.id, open: (init?: RequestInit) => worker.send(new URL(link.url).pathname, init) };
}

const summary = () => received.map(({ type, data }) => ({ type, ...data }));

describe("the events of a download link", () => {
	it("tell its creator that it was used and that the whole file went out", async () => {
		const worker = workerWith();
		const link = await createLink(worker);

		const response = await link.open();
		expect((await response.arrayBuffer()).byteLength).toBe(SIZE);
		await worker.settle();

		const common = {
			key: KEY,
			mediaId: "f1",
			kind: "file",
			visibility: "private",
			link: { id: link.id, maxUses: 1, metadata: METADATA },
			use: 1,
			size: SIZE,
		};
		expect(summary()).toEqual([
			{ type: "download.started", ...common },
			{ type: "download.finished", ...common, isComplete: true, bytesSent: SIZE },
		]);
		expect(received.every(isDownloadEvent)).toBe(true);
		expect(received.some(isMediaLifecycleEvent)).toBe(false);
	});

	it("never carry the link's URL or the storage prefix", async () => {
		const worker = workerWith();
		const link = await createLink(worker);
		await (await link.open()).arrayBuffer();
		await worker.settle();

		expect(JSON.stringify(received)).not.toMatch(/prefix-a|v1\/download/);
	});

	it("say that the download was cut when the client leaves", async () => {
		const worker = workerWith();
		// R2 hands a file over in pieces; the in-memory bucket, all at once.
		const readWhole = worker.mediaBucket.get;
		worker.mediaBucket.get = async (key) => {
			const object = await readWhole(key);
			const pull = (controller: ReadableStreamDefaultController) => controller.enqueue(new Uint8Array(SIZE / 100));
			return object && { ...object, body: new ReadableStream({ pull }, { highWaterMark: 0 }) };
		};
		const link = await createLink(worker);

		const reader = (await link.open()).body!.getReader();
		await reader.read();
		await reader.cancel();
		await worker.settle();

		expect(received.map(({ type }) => type)).toEqual(["download.started", "download.finished"]);
		const { data } = received[1] as DownloadFinishedEvent;
		expect(data).toMatchObject({ isComplete: false, use: 1, size: SIZE });
		expect(data.bytesSent).toBeGreaterThan(0);
		expect(data.bytesSent).toBeLessThan(SIZE / 10);
	});

	it("say which part and which use each answer was", async () => {
		const worker = workerWith();
		const link = await createLink(worker, { maxUses: 2 });

		await (await link.open({ headers: { Range: "bytes=0-99" } })).arrayBuffer();
		await (await link.open({ headers: { Range: "bytes=100-" } })).arrayBuffer();
		await worker.settle();

		const finished = received.filter((event) => event.type === "download.finished").map(({ data }) => data);
		expect(finished).toMatchObject([
			{ use: 1, range: { start: 0, end: 99 }, bytesSent: 100, isComplete: true },
			{ use: 2, range: { start: 100, end: SIZE - 1 }, bytesSent: SIZE - 100, isComplete: true },
		]);
	});

	it("tell of a link with no uses left once, however many times it's opened", async () => {
		const worker = workerWith();
		const link = await createLink(worker);
		await (await link.open()).arrayBuffer();

		const refused = [await link.open(), await link.open(), await link.open()];
		await worker.settle();

		expect(refused.map(({ status }) => status)).toEqual([410, 410, 410]);
		// What the visitor reads says nothing about the link.
		expect(await refused[0].json()).toEqual({ error: "This download link was already used", code: "link_used" });
		const rejected = received.filter((event) => event.type === "download.rejected");
		expect(rejected.map(({ data }) => data)).toMatchObject([{ reason: "link_used", link: { id: link.id } }]);
	});

	it("tell of an expired link", async () => {
		const worker = workerWith();
		const link = await createLink(worker, { expiresIn: 60 });
		vi.useFakeTimers({ now: Date.now() + 61_000 });

		expect((await link.open()).status).toBe(410);
		await worker.settle();
		expect(summary()).toMatchObject([{ type: "download.rejected", reason: "link_expired" }]);
	});

	it.each([
		["file_deleted", (worker: Worker) => worker.mediaBucket.objects.delete(`prefix-a/${KEY}`), {}],
		[
			"file_expired",
			(worker: Worker) => {
				worker.mediaBucket.objects.get(`prefix-a/${KEY}`)!.customMetadata = { expiresAt: "1" };
			},
			{},
		],
		["not_served", () => {}, { headers: { Range: `bytes=${SIZE}-` } }],
	])("tell that the link gave no file: %s", async (reason, change, init) => {
		const worker = workerWith();
		const link = await createLink(worker);
		change(worker);

		expect((await link.open(init)).ok).toBe(false);
		await worker.settle();
		expect(summary()).toMatchObject([{ type: "download.rejected", reason, link: { metadata: METADATA } }]);
	});

	it.each([
		["a webhook that didn't ask for them", "media.deleted,media.changed"],
		["a webhook with the default events", undefined],
	])("aren't sent to %s", async (_name, events) => {
		const worker = workerWith();
		Object.assign(worker.env, { MEDIA_WEBHOOK_EVENTS: events });
		const link = await createLink(worker);

		await (await link.open()).arrayBuffer();
		await link.open();
		await worker.settle();
		expect(received).toEqual([]);
	});

	it("stop when the webhook is turned off, also for links created before", async () => {
		const worker = workerWith();
		const link = await createLink(worker);
		Object.assign(worker.env, { MEDIA_WEBHOOK_URL: undefined });

		expect((await (await link.open()).arrayBuffer()).byteLength).toBe(SIZE);
		await worker.settle();
		expect(received).toEqual([]);
	});

	it("only tell what the webhook asks for", async () => {
		const worker = workerWith("download.finished");
		const link = await createLink(worker);
		await (await link.open()).arrayBuffer();
		await worker.settle();

		expect(received.map(({ type }) => type)).toEqual(["download.finished"]);
	});

	it("don't stop the download when the webhook is down", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.stubGlobal("fetch", () => Promise.reject(new Error("down")));
		const worker = workerWith();
		const link = await createLink(worker);

		expect((await (await link.open()).arrayBuffer()).byteLength).toBe(SIZE);
		await expect(worker.settle()).resolves.toBeDefined();
	});
});

describe("the metadata of a link", () => {
	it.each([
		["a value that isn't text", { orderId: 7 }],
		["a list", ["order-7"]],
		["more than 1 KB", { note: "x".repeat(1024) }],
	])("is refused with %s", async (_name, metadata) => {
		const response = await workerWith().postJson("/v1/token/download", { key: KEY, metadata });

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ code: "invalid_metadata" });
	});
});
