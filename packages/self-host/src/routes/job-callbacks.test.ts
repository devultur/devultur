import { verifyWebhookSignature } from "@devultur/core";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lockedFixture } from "../object-lock/worker-fixture";
import type { WorkerPlugin } from "../plugin";
import { updateRequestState, type WebhookConfig } from "../request-state";
import { JOB_TICKET_HEADER, signJobTicket } from "../transcode/job-ticket";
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

	interface CallbackOptions {
		credential: string;
		event?: Record<string, unknown>;
		/** The scope signed into the job ticket (null: launched without a webhook). Unset: signed by an older Worker. */
		ticketScope?: string | null;
	}

	async function sendCallback(fixture: ReturnType<typeof lockedFixture>, options: CallbackOptions) {
		fixture.kv.set(clientWebhookKvKey("vid4"), JSON.stringify({ url: CALLBACK_URL, credential: options.credential }));
		const { ticket } = await signJobTicket(fixture.env.DELIVERY_SIGN_SECRET, {
			videoId: "vid4",
			webhookScope: options.ticketScope,
		});
		const body = JSON.stringify(options.event ?? complete);
		await fixture.send("/v1/webhooks/transcode", { method: "POST", body, headers: { [JOB_TICKET_HEADER]: ticket } });
		await fixture.settle();
	}

	const completeJob = (fixture: ReturnType<typeof lockedFixture>, credential: string) =>
		sendCallback(fixture, { credential });

	it("is signed with the secret of the scope its ticket names, on every event, with no record per video", async () => {
		const fixture = lockedFixture({ plugins: [launcherScopes] });
		const started = { event: "transcode.started", videoId: "vid4", totalSegments: 3, duration: 6 };

		const event = { ...started, width: 1920, height: 1080 };
		await sendCallback(fixture, { credential: "", event, ticketScope: "launcher" });

		// The size of the source is for the Worker.
		expect(JSON.parse(callbacks[0]?.body ?? "")).toEqual(started);
		expect(await isSignedWith(callbacks[0], SECRET)).toBe(true);
	});

	it("ignores a per-video record when its ticket says the job was launched without a webhook", async () => {
		const fixture = lockedFixture({ plugins: [launcherScopes] });
		// Another job of the same video id, launched by an older Worker, left its scope here.
		fixture.kv.set("webhook-target:vid4", JSON.stringify({ scope: "launcher" }));

		await sendCallback(fixture, { credential: "app-secret", ticketScope: null });

		expect(callbacks[0]?.headers).not.toHaveProperty("webhook-signature");
	});

	it("of a job launched by an older Worker (no scope in its ticket) still finds the scope it kept per video", async () => {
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
	it("is signed with the secret the request's scope resolves to when the request state leaves it out", async () => {
		const leavesSecretOut: WorkerPlugin = {
			name: "per-request-webhook-no-secret",
			middleware: {
				afterAuth: [
					async (context, next) => {
						updateRequestState(context, { config: { webhooks: { scope: "project-1", url: webhook.url } } });
						await next();
					},
				],
			},
			resolveWebhookTarget: (_env, scope) => (scope === "project-1" ? webhook : null),
		};
		const fixture = lockedFixture({ plugins: [leavesSecretOut] });
		Object.assign(fixture.env, { GROQ_API_KEY: "g", MISTRAL_API_KEY: "m" });

		await fixture.send("/v1/captions", {
			method: "POST",
			body: JSON.stringify({ key: "private/video/vid1/raw/clip.mp4", locales: ["es-CO"], callbackUrl: CALLBACK_URL }),
			headers: { "Content-Type": "application/json" },
		});
		await fixture.settle();

		expect(JSON.parse(callbacks[0]?.body ?? "")).toMatchObject({ event: "captions.failed", videoId: "vid1" });
		expect(await isSignedWith(callbacks[0], SECRET)).toBe(true);
	});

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
