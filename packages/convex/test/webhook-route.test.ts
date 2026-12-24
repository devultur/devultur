import { createWebhookEvent, signWebhook } from "@devultur/core";
import type { HttpRouter } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentApi } from "../src/component/_generated/component.js";

// `registerDevulturWebhook`: the app's route verifies the signature, runs the component's mutation, then the app's.
vi.mock("convex/server", () => ({ httpActionGeneric: (handler: unknown) => handler }));

const { registerDevulturWebhook } = await import("../src/webhook-route");

const SECRET = "whsec_YXBwLXdlYmhvb2stc2VjcmV0LWZvci10ZXN0cw==";

type Handler = (ctx: unknown, request: Request) => Promise<Response>;

const component = {
	lifecycle: {
		applyLifecycleEvent: "component.applyLifecycleEvent",
		receiveEvent: "component.receiveEvent",
		markLifecycleEventHandled: "component.handled",
	},
} as unknown as ComponentApi;

const deleted = createWebhookEvent("media.deleted", {
	key: "public/image/img1/a.jpg",
	mediaId: "img1",
	kind: "image",
	visibility: "public",
	reason: "api",
});
const changed = createWebhookEvent("media.changed", {
	key: "public/image/img1/a.jpg",
	mediaId: "img1",
	changes: ["replaced"],
	etag: "e2",
});

const finished = createWebhookEvent("download.finished", {
	key: "private/file/f1/statement.pdf",
	mediaId: "f1",
	kind: "file",
	visibility: "private",
	link: { id: "link1", maxUses: 1, metadata: { orderId: "order-7" } },
	use: 1,
	size: 100,
	isComplete: true,
	bytesSent: 100,
});

function setup(options: { signingSecret?: string; failingHandler?: boolean; withoutDownloads?: boolean } = {}) {
	const routes: { path: string; method: string; handler: Handler }[] = [];
	const http = { route: (route: (typeof routes)[number]) => routes.push(route) } as unknown as HttpRouter;
	registerDevulturWebhook(http, component, {
		path: "/media-webhooks",
		signingSecret: options.signingSecret ?? SECRET,
		onMediaDeleted: "app.onMediaDeleted" as never,
		onMediaChanged: "app.onMediaChanged" as never,
		...(options.withoutDownloads ? {} : { onDownload: "app.onDownload" as never }),
	});
	// The component's ids, as `applyLifecycleEvent` keeps them: `received` until handled.
	const processed = new Map<string, "received" | "handled">();
	let isHandlerFailing = options.failingHandler === true;
	const runMutation = vi.fn(async (reference: string, args: Record<string, unknown>) => {
		if (reference === "component.applyLifecycleEvent") {
			const { id } = args.event as { id: string };
			const isDuplicate = processed.get(id) === "handled";
			if (!isDuplicate) processed.set(id, args.awaitsHandler ? "received" : "handled");
			return { isDuplicate, isApplied: !isDuplicate };
		}
		if (reference === "component.receiveEvent") {
			const isDuplicate = processed.get(args.id as string) === "handled";
			if (!isDuplicate) processed.set(args.id as string, "received");
			return { isDuplicate };
		}
		if (reference === "component.handled") processed.set(args.eventId as string, "handled");
		if (reference.startsWith("app.") && isHandlerFailing) throw new Error("app handler failed");
		return null;
	});
	const recover = () => {
		isHandlerFailing = false;
	};
	const post = async (payload: { id: string }, secret = SECRET) => {
		const body = JSON.stringify(payload);
		const headers = await signWebhook({ id: payload.id, payload: body, secret });
		const request = new Request("https://app.test/media-webhooks", { method: "POST", headers, body });
		return routes[0].handler({ runMutation }, request);
	};
	return { routes, runMutation, post, processed, recover };
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe("registerDevulturWebhook", () => {
	it("registers a POST route at the path", () => {
		const { routes } = setup();

		expect(routes.map(({ path, method }) => ({ path, method }))).toEqual([{ path: "/media-webhooks", method: "POST" }]);
	});

	it("runs the component's mutation, then the app's handler, then marks the event handled", async () => {
		const { runMutation, post } = setup();

		expect((await post(deleted)).status).toBe(200);
		expect((await post(changed)).status).toBe(200);

		expect(runMutation.mock.calls.map(([reference]) => reference)).toEqual([
			"component.applyLifecycleEvent",
			"app.onMediaDeleted",
			"component.handled",
			"component.applyLifecycleEvent",
			"app.onMediaChanged",
			"component.handled",
		]);
		expect(runMutation).toHaveBeenCalledWith("component.applyLifecycleEvent", { event: deleted, awaitsHandler: true });
		expect(runMutation).toHaveBeenCalledWith("app.onMediaDeleted", { event: deleted });
	});

	it("runs the app's handler once for a redelivered event", async () => {
		const { runMutation, post } = setup();

		await post(deleted);
		const redelivery = await post(deleted);

		expect(redelivery.status).toBe(200);
		expect(runMutation.mock.calls.filter(([reference]) => reference === "app.onMediaDeleted")).toHaveLength(1);
	});

	it("answers 500 when the app's handler fails, and the retry runs it again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { post, processed, recover, runMutation } = setup({ failingHandler: true });

		const failed = await post(deleted);
		expect(failed.status).toBe(500);
		expect(processed.get(deleted.id)).toBe("received");

		recover();
		const retried = await post(deleted);

		expect(retried.status).toBe(200);
		expect(processed.get(deleted.id)).toBe("handled");
		expect(runMutation.mock.calls.filter(([reference]) => reference === "app.onMediaDeleted")).toHaveLength(2);
	});

	it("runs the app's handler on the retry of an event whose first delivery died before it", async () => {
		const { post, processed, runMutation } = setup();
		// The component recorded the id, and the action died before the handler ran.
		processed.set(deleted.id, "received");

		expect((await post(deleted)).status).toBe(200);
		expect(runMutation).toHaveBeenCalledWith("app.onMediaDeleted", { event: deleted });
	});

	it("hands a download to the app once, without touching the component's records", async () => {
		const { runMutation, post } = setup();

		expect((await post(finished)).status).toBe(200);
		expect((await post(finished)).status).toBe(200);

		expect(runMutation.mock.calls.map(([reference]) => reference)).toEqual([
			"component.receiveEvent",
			"app.onDownload",
			"component.handled",
			"component.receiveEvent",
		]);
		expect(runMutation).toHaveBeenCalledWith("app.onDownload", { event: finished });
	});

	it("runs the app's download handler again when it failed", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { post, recover, runMutation } = setup({ failingHandler: true });

		expect((await post(finished)).status).toBe(500);
		recover();
		expect((await post(finished)).status).toBe(200);
		expect(runMutation.mock.calls.filter(([reference]) => reference === "app.onDownload")).toHaveLength(2);
	});

	it("acknowledges a download the app has no handler for", async () => {
		const { runMutation, post } = setup({ withoutDownloads: true });

		expect((await post(finished)).status).toBe(200);
		expect(runMutation).not.toHaveBeenCalled();
	});

	it("drops the fields a newer Worker adds to a download", async () => {
		const { runMutation, post } = setup();

		await post({
			...finished,
			data: { ...finished.data, country: "CO", link: { ...finished.data.link, uses: 1 } },
		} as never);
		expect(runMutation).toHaveBeenCalledWith("app.onDownload", { event: finished });
	});

	it("leaves out the metadata Convex can't hold: with it, every retry would fail and the download be lost", async () => {
		const { runMutation, post } = setup();
		const metadata = { orderId: "order-7", año: "2026", $ref: "1", _id: "2", "": "3" };

		await post({ ...finished, data: { ...finished.data, link: { ...finished.data.link, metadata } } });
		expect(runMutation).toHaveBeenCalledWith("app.onDownload", { event: finished });
	});

	it("refuses an unsigned or wrongly signed request", async () => {
		const { runMutation, post, routes } = setup();

		const wrong = await post(deleted, "another-secret");
		const unsigned = await routes[0].handler(
			{ runMutation },
			new Request("https://app.test/media-webhooks", { method: "POST", body: JSON.stringify(deleted) }),
		);

		expect([wrong.status, unsigned.status]).toEqual([401, 401]);
		expect(runMutation).not.toHaveBeenCalled();
	});

	it("reads DEVULTUR_WEBHOOK_SECRET when no secret is passed, and fails closed without one", async () => {
		const routes: { handler: Handler }[] = [];
		const http = { route: (route: { handler: Handler }) => routes.push(route) } as unknown as HttpRouter;
		registerDevulturWebhook(http, component, { path: "/media-webhooks" });
		const body = JSON.stringify(deleted);
		const request = async () =>
			new Request("https://app.test/media-webhooks", {
				method: "POST",
				headers: await signWebhook({ id: deleted.id, payload: body, secret: SECRET }),
				body,
			});
		const runMutation = vi.fn(async () => ({ isDuplicate: false, isApplied: true }));

		const withoutSecret = await routes[0].handler({ runMutation }, await request());
		vi.stubEnv("DEVULTUR_WEBHOOK_SECRET", SECRET);
		const withSecret = await routes[0].handler({ runMutation }, await request());

		expect([withoutSecret.status, withSecret.status]).toEqual([401, 200]);
	});

	it("acknowledges other event types without running anything", async () => {
		const { runMutation, post } = setup();
		const transcode = createWebhookEvent("transcode.complete", {
			event: "transcode.complete",
			videoId: "v1",
			duration: 1,
			playlistKey: "p.m3u8",
			thumbnailKey: "t.jpg",
		});

		expect((await post(transcode)).status).toBe(204);
		expect(runMutation).not.toHaveBeenCalled();
	});
});
