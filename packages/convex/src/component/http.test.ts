import { createWebhookEvent, signWebhook } from "@devultur/core";
import { afterEach, describe, expect, it, vi } from "vitest";

type Handler = (ctx: { runMutation: (...args: unknown[]) => Promise<void> }, request: Request) => Promise<Response>;

const { routes, componentEnv } = vi.hoisted(() => ({
	routes: [] as { path: string; handler: Handler }[],
	componentEnv: {} as { DEVULTUR_SECRET?: string; DEVULTUR_WEBHOOK_SECRET?: string },
}));

vi.mock("convex/server", () => ({
	httpRouter: () => ({ route: (route: { path: string; handler: Handler }) => routes.push(route) }),
}));
vi.mock("./_generated/server", () => ({ env: componentEnv, httpAction: (handler: Handler) => handler }));
vi.mock("./_generated/api", () => ({
	api: { lifecycle: { applyLifecycleEvent: "applyLifecycleEvent" } },
	internal: { public: { handleWebhookEvent: "handleWebhookEvent" } },
}));

await import("./http");

function webhook(authorization?: string) {
	const handler = routes.find((route) => route.path === "/webhook")?.handler;
	if (!handler) throw new Error("webhook route not registered");
	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (authorization !== undefined) headers.Authorization = authorization;
	const runMutation = vi.fn(async () => {});
	const request = new Request("https://app.test/webhook", {
		method: "POST",
		headers,
		body: JSON.stringify({ event: "transcode.started" }),
	});
	return { response: handler({ runMutation }, request), runMutation };
}

afterEach(() => {
	delete componentEnv.DEVULTUR_SECRET;
	delete componentEnv.DEVULTUR_WEBHOOK_SECRET;
});

const SIGNING_SECRET = "whsec_Y29tcG9uZW50LXdlYmhvb2stc2VjcmV0";

interface SignedOptions {
	/** The `webhook-id`. Default: the payload's (an envelope's `id`; a bare callback event has none). */
	id?: string;
	secret?: string;
	authorization?: string;
}

async function signed(payload: object, options: SignedOptions = {}) {
	const handler = routes.find((route) => route.path === "/webhook")?.handler;
	if (!handler) throw new Error("webhook route not registered");
	const body = JSON.stringify(payload);
	const id = options.id ?? (payload as { id: string }).id;
	const signature = await signWebhook({ id, payload: body, secret: options.secret ?? SIGNING_SECRET });
	const headers = options.authorization ? { ...signature, Authorization: options.authorization } : signature;
	const runMutation = vi.fn(async () => {});
	const request = new Request("https://app.test/webhook", { method: "POST", headers, body });
	return { response: await handler({ runMutation }, request), runMutation };
}

const deletedEvent = createWebhookEvent("media.deleted", {
	key: "public/image/img1/a.jpg",
	mediaId: "img1",
	kind: "image",
	visibility: "public",
	reason: "api",
});

describe("component webhook receiver, signed", () => {
	it("applies a signed lifecycle event", async () => {
		componentEnv.DEVULTUR_SECRET = "sk_secret";
		componentEnv.DEVULTUR_WEBHOOK_SECRET = SIGNING_SECRET;

		const { response, runMutation } = await signed(deletedEvent);

		expect(response.status).toBe(200);
		expect(runMutation).toHaveBeenCalledWith("applyLifecycleEvent", { event: deletedEvent });
	});

	it("accepts either secret during a rotation", async () => {
		componentEnv.DEVULTUR_WEBHOOK_SECRET = `whsec_b2xk ${SIGNING_SECRET}`;

		const { response } = await signed(deletedEvent);

		expect(response.status).toBe(200);
	});

	it("runs a signed transcode event's data through the transcode handler", async () => {
		componentEnv.DEVULTUR_WEBHOOK_SECRET = SIGNING_SECRET;
		const data = { event: "transcode.started" as const, videoId: "v1", totalSegments: 1, duration: 2 };

		const event = createWebhookEvent("transcode.started", data);

		const { response, runMutation } = await signed(event);

		expect(response.status).toBe(200);
		expect(runMutation).toHaveBeenCalledWith("handleWebhookEvent", {
			...data,
			envelope: { occurredAt: event.occurredAt, id: event.id },
		});
	});

	it("acknowledges a signed webhook.test without running anything", async () => {
		componentEnv.DEVULTUR_WEBHOOK_SECRET = SIGNING_SECRET;

		const { response, runMutation } = await signed(createWebhookEvent("webhook.test", {}));

		expect(response.status).toBe(200);
		expect(runMutation).not.toHaveBeenCalled();
	});

	it("acknowledges a download without running anything: it changes no record", async () => {
		componentEnv.DEVULTUR_WEBHOOK_SECRET = SIGNING_SECRET;
		const rejected = createWebhookEvent("download.rejected", {
			key: "private/file/f1/a.pdf",
			mediaId: "f1",
			kind: "file",
			visibility: "private",
			link: { id: "link1", maxUses: 1 },
			reason: "link_used",
		});

		const { response, runMutation } = await signed(rejected);

		expect(response.status).toBe(200);
		expect(runMutation).not.toHaveBeenCalled();
	});

	it("rejects a webhook.test signed with another secret", async () => {
		componentEnv.DEVULTUR_WEBHOOK_SECRET = SIGNING_SECRET;

		const { response } = await signed(createWebhookEvent("webhook.test", {}), { secret: "another-secret" });

		expect(response.status).toBe(401);
	});

	it("rejects a signature made with another secret", async () => {
		componentEnv.DEVULTUR_WEBHOOK_SECRET = SIGNING_SECRET;

		const { response, runMutation } = await signed(deletedEvent, { secret: "another-secret" });

		expect(response.status).toBe(401);
		expect(runMutation).not.toHaveBeenCalled();
	});

	it("runs a job's signed callback, a bare event without a bearer, through the transcode handler", async () => {
		componentEnv.DEVULTUR_SECRET = "sk_secret";
		componentEnv.DEVULTUR_WEBHOOK_SECRET = SIGNING_SECRET;
		const callback = { event: "transcode.complete" as const, videoId: "v1", duration: 2 };

		const { response, runMutation } = await signed(callback, { id: "msg_1" });

		expect(response.status).toBe(200);
		expect(runMutation).toHaveBeenCalledWith("handleWebhookEvent", callback);
	});

	it("takes a signed callback by its bearer when DEVULTUR_WEBHOOK_SECRET is unset", async () => {
		componentEnv.DEVULTUR_SECRET = "sk_secret";
		const callback = { event: "transcode.complete" as const, videoId: "v1", duration: 2 };

		const { response } = await signed(callback, { id: "msg_1", authorization: "Bearer sk_secret" });

		expect(response.status).toBe(200);
	});

	it("rejects a signed event when DEVULTUR_WEBHOOK_SECRET is unset", async () => {
		componentEnv.DEVULTUR_SECRET = "sk_secret";

		const { response, runMutation } = await signed(deletedEvent);

		expect(response.status).toBe(401);
		expect(runMutation).not.toHaveBeenCalled();
	});
});

describe("component webhook receiver", () => {
	it("runs the event for the configured bearer", async () => {
		componentEnv.DEVULTUR_SECRET = "sk_secret";
		const { response, runMutation } = webhook("Bearer sk_secret");
		expect((await response).status).toBe(200);
		expect(runMutation).toHaveBeenCalledOnce();
	});

	it("rejects a wrong bearer", async () => {
		componentEnv.DEVULTUR_SECRET = "sk_secret";
		const { response, runMutation } = webhook("Bearer sk_other");
		expect((await response).status).toBe(401);
		expect(runMutation).not.toHaveBeenCalled();
	});

	it.each([
		["unset", undefined, "Bearer undefined"],
		["empty", "", "Bearer "],
	])("fails closed when DEVULTUR_SECRET is %s", async (_label, secret, authorization) => {
		if (secret !== undefined) componentEnv.DEVULTUR_SECRET = secret;
		const { response, runMutation } = webhook(authorization);
		expect((await response).status).toBe(401);
		expect(runMutation).not.toHaveBeenCalled();
	});
});
