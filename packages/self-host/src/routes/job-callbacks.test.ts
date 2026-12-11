import { verifyWebhookSignature } from "@devultur/core";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lockedFixture } from "../object-lock/worker-fixture";
import type { WorkerPlugin } from "../plugin";
import { updateRequestState, type WebhookConfig } from "../request-state";
import type { WorkerApp } from "../types";
import { captions } from "./captions";
import { clientWebhookKvKey } from "./webhooks";

// A job's `callbackUrl` gets each event signed with the secret of the job's webhook, the one its media events are
// signed with, and keeps the bearer its scope sets.
const CALLBACK_URL = "https://app.example.com/devultur/webhook";
const SECRET = "whsec_Y2FsbGJhY2stc2lnbmluZy10ZXN0LXNlY3JldA==";
const webhook: WebhookConfig = { url: "https://hooks.example.com/media", secret: SECRET };
const complete = { event: "transcode.complete", videoId: "vid4", duration: 1 };

interface Callback {
	headers: Record<string, string>;
	body: string;
}

let callbacks: Callback[];

beforeEach(() => {
	callbacks = [];
	vi.spyOn(console, "log").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
		if (String(url).includes("groq")) return new Response("{}", { status: 429 });
		if (String(url) === CALLBACK_URL) {
			callbacks.push({ headers: init?.headers as Record<string, string>, body: String(init?.body) });
		}
		return new Response(null, { status: 200 });
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const isSignedWith = async (callback: Callback | undefined, secret: string) =>
	callback !== undefined &&
	(await verifyWebhookSignature({ payload: callback.body, headers: callback.headers, secret })).ok;

describe("a transcode job's callback", () => {
	const launcherScopes: WorkerPlugin = {
		name: "launcher-scopes",
		resolveWebhookTarget: (_env, scope) => (scope === "launcher" ? webhook : null),
	};

	async function completeJob(fixture: ReturnType<typeof lockedFixture>, credential: string) {
		fixture.kv.set(clientWebhookKvKey("vid4"), JSON.stringify({ url: CALLBACK_URL, credential }));
		await fixture.send("/v1/webhooks/transcode", { method: "POST", body: JSON.stringify(complete) });
		await fixture.settle();
	}

	it("is signed with the launching scope's webhook secret and keeps its bearer", async () => {
		const fixture = lockedFixture({ plugins: [launcherScopes] });
		fixture.kv.set("webhook-target:vid4", JSON.stringify({ scope: "launcher" }));

		await completeJob(fixture, "app-secret");

		expect(callbacks).toHaveLength(1);
		expect(JSON.parse(callbacks[0]?.body ?? "")).toMatchObject(complete);
		expect(callbacks[0]?.headers.Authorization).toBe("Bearer app-secret");
		expect(await isSignedWith(callbacks[0], SECRET)).toBe(true);
	});

	it("stored without a bearer, carries the signature alone", async () => {
		const fixture = lockedFixture({ config: { webhooks: webhook } });

		await completeJob(fixture, "");

		expect(callbacks[0]?.headers).not.toHaveProperty("Authorization");
		expect(await isSignedWith(callbacks[0], SECRET)).toBe(true);
	});

	it("is unsigned without a webhook, as before", async () => {
		const fixture = lockedFixture();

		await completeJob(fixture, "app-secret");

		expect(callbacks[0]?.headers.Authorization).toBe("Bearer app-secret");
		expect(callbacks[0]?.headers).not.toHaveProperty("webhook-signature");
	});

	it("is unsigned once the launching scope no longer resolves", async () => {
		const fixture = lockedFixture({ plugins: [launcherScopes] });
		fixture.kv.set("webhook-target:vid4", JSON.stringify({ scope: "removed" }));

		await completeJob(fixture, "app-secret");

		expect(callbacks[0]?.headers).not.toHaveProperty("webhook-signature");
	});
});

describe("a captions job's callback", () => {
	const env = {
		MEDIA_BUCKET: {
			get: async () => ({ body: new Response("audio").body, customMetadata: {} }),
			put: async () => {},
			head: async () => null,
		},
		GROQ_API_KEY: "g",
		MISTRAL_API_KEY: "m",
		MEDIA_KV: { put: async () => {}, get: async () => null },
	} as unknown as WorkerApp["Bindings"];

	it("is signed with the request's webhook secret", async () => {
		const app = new Hono<WorkerApp>();
		app.use("*", async (context, next) => {
			updateRequestState(context, { config: { webhooks: { ...webhook, scope: "project-1" } }, webhookCredential: "" });
			await next();
		});
		app.route("/v1/captions", captions);

		await app.request(
			"http://worker/v1/captions",
			{
				method: "POST",
				body: JSON.stringify({ key: "public/video/vid1/raw/clip.mp4", locales: ["es-CO"], callbackUrl: CALLBACK_URL }),
				headers: { "Content-Type": "application/json" },
			},
			env,
		);

		expect(JSON.parse(callbacks[0]?.body ?? "")).toMatchObject({ event: "captions.failed", videoId: "vid1" });
		expect(callbacks[0]?.headers).not.toHaveProperty("Authorization");
		expect(await isSignedWith(callbacks[0], SECRET)).toBe(true);
	});
});
