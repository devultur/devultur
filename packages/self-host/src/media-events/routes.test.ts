import { verifyWebhookSignature, type WebhookEvent } from "@devultur/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KvPrefix } from "../helpers";
import { lockedFixture, RAW_KEY } from "../object-lock/worker-fixture";
import type { WorkerPlugin } from "../plugin";
import { defaultPlugins } from "../plugins";
import { jobReport } from "../plugins/worker-secret-auth-test-env";
import type { WorkerConfig } from "../request-state";
import { updateRequestState } from "../request-state";
import { sniffableBytes } from "../test-fixtures";
import { createWebhookConsumer, type WebhookMessage } from "./delivery";

const queueMessage = (body: WebhookMessage) => ({ body, attempts: 1, ack: vi.fn(), retry: vi.fn() });

// Every route that deletes or changes stored media emits its event once, signed to the configured webhook.
const WEBHOOK_URL = "https://hooks.example.com/media";
const SECRET = "whsec_bWVkaWEtZXZlbnRzLXRlc3Qtc2VjcmV0";
const config: WorkerConfig = { webhooks: { url: WEBHOOK_URL, secret: SECRET } };

const IMAGE_KEY = "public/image/img1/photo.jpg";
const FREE_RAW_KEY = "private/video/vid2/raw/clip.mp4";

let received: { event: WebhookEvent; isSigned: boolean }[];

beforeEach(() => {
	received = [];
	vi.spyOn(console, "log").mockImplementation(() => {});
	vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
		expect(url).toBe(WEBHOOK_URL);
		const payload = String(init.body);
		const verification = await verifyWebhookSignature({ payload, headers: init.headers as never, secret: SECRET });
		received.push({ event: JSON.parse(payload), isSigned: verification.ok });
		return new Response(null, { status: 204 });
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function fixtureWith(options: { plugins?: WorkerPlugin[] } = {}) {
	const fixture = lockedFixture({ config, ...options });
	const put = (key: string) =>
		fixture.mediaBucket.objects.set(key, { bytes: new Uint8Array(4), httpMetadata: {}, customMetadata: {} });
	put(IMAGE_KEY);
	put(FREE_RAW_KEY);
	put("private/video/vid2/hls/playlist.m3u8");
	return { ...fixture, put };
}

const eventsOf = () => received.map(({ event }) => ({ type: event.type, data: event.data }));

describe("media events of the routes", () => {
	it("a video delete is one signed media.deleted for its folder", async () => {
		const fixture = fixtureWith();

		const response = await fixture.send("/v1/media/videos/vid2", { method: "DELETE" });
		await fixture.settle();

		expect(response.status).toBe(200);
		expect(received).toHaveLength(1);
		expect(received[0].isSigned).toBe(true);
		expect(received[0].event).toMatchObject({ id: expect.stringMatching(/^evt_/), apiVersion: 1 });
		expect(eventsOf()).toEqual([
			{
				type: "media.deleted",
				data: { key: "private/video/vid2", mediaId: "vid2", kind: "video", visibility: "private", reason: "api" },
			},
		]);
	});

	it("a video delete that found nothing sends nothing", async () => {
		const fixture = fixtureWith();

		await fixture.send("/v1/media/videos/missing", { method: "DELETE" });
		await fixture.settle();

		expect(received).toEqual([]);
	});

	it("a delete a lock refuses sends nothing", async () => {
		const fixture = fixtureWith();

		const videoDelete = await fixture.send("/v1/media/videos/vid1", { method: "DELETE" });
		const keyDelete = await fixture.send(`/v1/media/${RAW_KEY}`, { method: "DELETE" });
		await fixture.settle();

		expect([videoDelete.status, keyDelete.status]).toEqual([409, 409]);
		expect(received).toEqual([]);
	});

	it("a key delete is a media.deleted of the image", async () => {
		const fixture = fixtureWith();

		const response = await fixture.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await fixture.settle();

		expect(response.status).toBe(204);
		expect(eventsOf()).toEqual([
			{
				type: "media.deleted",
				data: { key: IMAGE_KEY, mediaId: "img1", kind: "image", visibility: "public", reason: "api" },
			},
		]);
	});

	it("a key delete of an asset uses its key as the media id", async () => {
		const fixture = fixtureWith();
		fixture.put("private/asset/exports/report.zip");

		await fixture.send("/v1/media/private/asset/exports/report.zip", { method: "DELETE" });
		await fixture.settle();

		expect(eventsOf()).toEqual([
			{
				type: "media.deleted",
				data: {
					key: "private/asset/exports/report.zip",
					mediaId: "private/asset/exports/report.zip",
					kind: "asset",
					visibility: "private",
					reason: "api",
				},
			},
		]);
	});

	it("deleting a video's original by key is original-deleted, and one of its outputs is no event", async () => {
		const fixture = fixtureWith();
		const etag = (await fixture.mediaBucket.head(FREE_RAW_KEY))?.etag;

		await fixture.send(`/v1/media/${FREE_RAW_KEY}`, { method: "DELETE" });
		await fixture.send("/v1/media/private/video/vid2/hls/playlist.m3u8", { method: "DELETE" });
		await fixture.settle();

		expect(eventsOf()).toEqual([
			{ type: "media.changed", data: { key: FREE_RAW_KEY, mediaId: "vid2", changes: ["original-deleted"], etag } },
		]);
	});

	it("a lock change is a media.changed with the new lock; a refused one is none", async () => {
		const fixture = fixtureWith();
		const until = "2999-06-01T00:00:00Z";

		const applied = await fixture.send(`/v1/lock/${IMAGE_KEY}`, {
			method: "PUT",
			body: JSON.stringify({ mode: "governance", until }),
		});
		const refused = await fixture.send(`/v1/lock/${RAW_KEY}`, {
			method: "PUT",
			body: JSON.stringify({ remove: true }),
		});
		await fixture.settle();

		expect([applied.status, refused.status]).toEqual([200, 409]);
		expect(eventsOf()).toEqual([
			{
				type: "media.changed",
				data: {
					key: IMAGE_KEY,
					mediaId: "img1",
					changes: ["lock"],
					lock: { retention: { mode: "governance", until, derivatives: "inherit" }, hold: false },
					etag: (await fixture.mediaBucket.head(IMAGE_KEY))?.etag,
				},
			},
		]);
	});

	it("a hold is a media.changed per object it changed", async () => {
		const fixture = fixtureWith();

		await fixture.send("/v1/lock/hold", {
			method: "POST",
			body: JSON.stringify({ hold: true, keys: [IMAGE_KEY, "public/image/missing/x.jpg"] }),
		});
		await fixture.settle();

		expect(eventsOf()).toEqual([
			{
				type: "media.changed",
				data: {
					key: IMAGE_KEY,
					mediaId: "img1",
					changes: ["hold"],
					lock: { hold: true },
					etag: expect.any(String),
				},
			},
		]);
	});

	it("a hold or lock change on a video's output is no event: only originals are media", async () => {
		const fixture = fixtureWith();
		const segment = "private/video/vid2/hls/playlist.m3u8";

		const hold = await fixture.send("/v1/lock/hold", {
			method: "POST",
			body: JSON.stringify({ hold: true, keys: [segment, FREE_RAW_KEY] }),
		});
		const lock = await fixture.send(`/v1/lock/${segment}`, {
			method: "PUT",
			body: JSON.stringify({ mode: "governance", until: "2999-06-01T00:00:00Z" }),
		});
		await fixture.settle();

		expect([hold.status, lock.status]).toEqual([200, 200]);
		expect(eventsOf().map(({ data }) => (data as { key: string }).key)).toEqual([FREE_RAW_KEY]);
	});

	it("hands a request's events to the queue in one batch", async () => {
		const fixture = fixtureWith();
		const queue = { sendBatch: vi.fn(async (_messages: unknown[]) => {}) };
		Object.assign(fixture.env, { WEBHOOK_QUEUE: queue });
		const keys = ["public/image/q1/a.jpg", "public/image/q2/a.jpg", "public/image/q3/a.jpg"];
		for (const key of keys) fixture.put(key);

		await fixture.send("/v1/lock/hold", { method: "POST", body: JSON.stringify({ hold: true, keys }) });
		await fixture.settle();

		expect(queue.sendBatch).toHaveBeenCalledTimes(1);
		expect(queue.sendBatch.mock.calls[0][0]).toHaveLength(3);
		expect(JSON.stringify(queue.sendBatch.mock.calls)).not.toContain(SECRET);
		expect(received).toEqual([]);
	});

	it("an overwrite is a media.changed with replaced and the new etag; a first write is none", async () => {
		const fixture = fixtureWith();
		const write = (key: string) =>
			fixture.send(`/v1/upload/${key}`, {
				method: "PUT",
				headers: { "Content-Type": "image/jpeg" },
				body: sniffableBytes("image/jpeg", 32),
			});

		const overwrite = await write(IMAGE_KEY);
		const created = await write("public/image/img9/new.jpg");
		await fixture.settle();

		expect([overwrite.status, created.status]).toEqual([200, 200]);
		const etag = (await fixture.mediaBucket.head(IMAGE_KEY))?.etag;
		expect(eventsOf()).toEqual([
			{ type: "media.changed", data: { key: IMAGE_KEY, mediaId: "img1", changes: ["replaced"], etag } },
		]);
	});

	it("deleting the original after a transcode is original-deleted, sent to the webhook of the launching scope", async () => {
		const launchUrl = "https://launcher.example.com/hooks";
		// The launch stored only the scope: a plugin resolves it to its URL and current secret when the callback comes.
		const resolver: WorkerPlugin = {
			name: "launcher-scopes",
			resolveWebhookTarget: (_env, scope) =>
				scope === "launcher" ? { url: launchUrl, secret: SECRET, events: ["media.changed"] } : null,
		};
		const fixture = fixtureWith({ plugins: [resolver] });
		const etag = (await fixture.mediaBucket.head(FREE_RAW_KEY))?.etag;
		fixture.kv.set(
			`${KvPrefix.TRANSCODE_RAW}:vid2`,
			JSON.stringify({ storageKey: FREE_RAW_KEY, deleteOnComplete: true }),
		);
		fixture.kv.set("webhook-target:vid2", JSON.stringify({ scope: "launcher" }));
		const urls: string[] = [];
		const fetchMock = vi.fn(async (url: string) => {
			urls.push(url);
			return new Response(null, { status: 200 });
		});
		vi.stubGlobal("fetch", fetchMock);

		const complete = { event: "transcode.complete", videoId: "vid2", duration: 1 };
		await fixture.send("/v1/webhooks/transcode", await jobReport(complete, fixture.env.DELIVERY_SIGN_SECRET));
		await fixture.settle();

		expect(fixture.mediaBucket.objects.has(FREE_RAW_KEY)).toBe(false);
		expect(urls).toEqual([launchUrl]);
		const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(JSON.parse(String(init.body))).toMatchObject({
			type: "media.changed",
			data: { key: FREE_RAW_KEY, mediaId: "vid2", changes: ["original-deleted"], etag },
		});
	});

	it("fans transcode events out only to an endpoint that opted in", async () => {
		const optedIn = lockedFixture({ config: { webhooks: { ...config.webhooks!, events: ["transcode.complete"] } } });
		const fixture = fixtureWith();
		const complete = { event: "transcode.complete", videoId: "vid3", duration: 1 };

		for (const { send, settle, env } of [fixture, optedIn]) {
			await send("/v1/webhooks/transcode", await jobReport(complete, env.DELIVERY_SIGN_SECRET));
			await settle();
		}

		expect(eventsOf()).toEqual([{ type: "transcode.complete", data: expect.objectContaining(complete) }]);
	});

	it("sends nothing without a webhook configured", async () => {
		const fixture = lockedFixture();

		await fixture.send("/v1/media/videos/vid2", { method: "DELETE" });
		await fixture.settle();

		expect(received).toEqual([]);
	});
});

describe("a per-request webhook in the routes", () => {
	const APP_URL = "https://app-one.example.com/hooks";
	const perRequest = (webhooks: WorkerConfig["webhooks"]): WorkerPlugin => ({
		name: "per-request-webhook",
		middleware: {
			afterAuth: [
				async (context, next) => {
					updateRequestState(context, { config: { webhooks } });
					await next();
				},
			],
		},
		resolveWebhookTarget: (_env, scope) => (scope === webhooks?.scope ? (webhooks ?? null) : null),
	});

	it("without a scope fails the request instead of falling back to the static config's", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const fixture = fixtureWith({ plugins: [perRequest({ url: APP_URL, secret: SECRET })] });

		const response = await fixture.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await fixture.settle();

		expect(response.status).toBe(500);
		expect(received).toEqual([]);
	});

	it("goes to the same URL queued as direct, never the static config's", async () => {
		const plugin = perRequest({ scope: "app:1", url: APP_URL, secret: SECRET });
		const urls: string[] = [];
		vi.stubGlobal("fetch", async (url: string) => {
			urls.push(url);
			return new Response(null, { status: 204 });
		});

		const direct = fixtureWith({ plugins: [plugin] });
		await direct.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await direct.settle();

		const queued = fixtureWith({ plugins: [plugin] });
		const queue = { sendBatch: vi.fn(async (_messages: { body: WebhookMessage }[]) => {}) };
		Object.assign(queued.env, { WEBHOOK_QUEUE: queue });
		await queued.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await queued.settle();
		const messages = queue.sendBatch.mock.calls[0][0].map(({ body }) => queueMessage(body));
		const consumer = createWebhookConsumer({ plugins: [...defaultPlugins(config), plugin] });
		await consumer({ queue: "q", messages } as unknown as MessageBatch<WebhookMessage>, queued.env as never);

		expect(urls).toEqual([APP_URL, APP_URL]);
		expect(urls).not.toContain(WEBHOOK_URL);
	});
});

describe("a per-request webhook without its secret", () => {
	const APP_URL = "https://app-one.example.com/hooks";
	const leavesSecretOut = (resolves: boolean): WorkerPlugin => ({
		name: "per-request-webhook-no-secret",
		middleware: {
			afterAuth: [
				async (context, next) => {
					updateRequestState(context, { config: { webhooks: { scope: "app:1", url: APP_URL } } });
					await next();
				},
			],
		},
		...(resolves
			? { resolveWebhookTarget: (_env, scope) => (scope === "app:1" ? { url: APP_URL, secret: SECRET } : null) }
			: {}),
	});
	let signedUrls: Array<{ url: string; isSigned: boolean }>;

	beforeEach(() => {
		signedUrls = [];
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			const payload = String(init.body);
			const verification = await verifyWebhookSignature({ payload, headers: init.headers as never, secret: SECRET });
			signedUrls.push({ url, isSigned: verification.ok });
			return new Response(null, { status: 204 });
		});
	});

	it("is signed with the secret its scope resolves to when delivered, direct or queued", async () => {
		const plugin = leavesSecretOut(true);
		const direct = fixtureWith({ plugins: [plugin] });
		await direct.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await direct.settle();

		const queued = fixtureWith({ plugins: [plugin] });
		const queue = { sendBatch: vi.fn(async (_messages: { body: WebhookMessage }[]) => {}) };
		Object.assign(queued.env, { WEBHOOK_QUEUE: queue });
		await queued.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await queued.settle();
		const messages = queue.sendBatch.mock.calls[0][0].map(({ body }) => queueMessage(body));
		expect(JSON.stringify(messages)).not.toContain(SECRET);
		const consumer = createWebhookConsumer({ plugins: [...defaultPlugins(config), plugin] });
		await consumer({ queue: "q", messages } as unknown as MessageBatch<WebhookMessage>, queued.env as never);

		expect(signedUrls).toEqual([
			{ url: APP_URL, isSigned: true },
			{ url: APP_URL, isSigned: true },
		]);
	});

	it("sends nothing when no resolver knows its scope, and logs the event as undeliverable", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const fixture = fixtureWith({ plugins: [leavesSecretOut(false)] });

		await fixture.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await fixture.settle();

		expect(signedUrls).toEqual([]);
		const records = [...fixture.kv.entries()].filter(([key]) => key.startsWith("webhook-delivery:"));
		expect(records.map(([, value]) => JSON.parse(value))).toEqual([
			expect.objectContaining({ type: "media.deleted", scope: "app:1", status: "undeliverable", attempts: 0 }),
		]);
	});
});

describe("onWebhookDelivery in the routes", () => {
	it("gets the record of each direct delivery, with its event", async () => {
		const deliveries: Array<{ type: string; status: string }> = [];
		const fixture = fixtureWith({
			plugins: [
				{
					name: "delivery-history",
					onWebhookDelivery: (_env, { event, record }) =>
						void deliveries.push({ type: event.type, status: record.status }),
				},
			],
		});

		await fixture.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await fixture.settle();

		expect(deliveries).toEqual([{ type: "media.deleted", status: "delivered" }]);
	});
});

describe("onMediaEvent", () => {
	it("replaces the built-in delivery: the hook gets the event, the webhook nothing", async () => {
		const seen: WebhookEvent[] = [];
		const plugin: WorkerPlugin = { name: "events", onMediaEvent: (_context, event) => void seen.push(event) };
		const fixture = fixtureWith({ plugins: [plugin] });

		await fixture.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await fixture.settle();

		expect(received).toEqual([]);
		expect(seen.map((event) => event.type)).toEqual(["media.deleted"]);
	});

	it("runs without any webhook configured, and a failing hook doesn't fail the request", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const seen: string[] = [];
		const plugins: WorkerPlugin[] = [
			{ name: "failing", onMediaEvent: () => Promise.reject(new Error("down")) },
			{ name: "events", onMediaEvent: (_context, event) => void seen.push(event.type) },
		];
		const fixture = lockedFixture({ plugins });
		fixture.mediaBucket.objects.set(IMAGE_KEY, { bytes: new Uint8Array(4), httpMetadata: {}, customMetadata: {} });

		const response = await fixture.send(`/v1/media/${IMAGE_KEY}`, { method: "DELETE" });
		await fixture.settle();

		expect(response.status).toBe(204);
		expect(seen).toEqual(["media.deleted"]);
	});
});
