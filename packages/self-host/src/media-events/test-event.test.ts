import { verifyWebhookSignature, type WebhookEvent } from "@devultur/core";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lockedFixture } from "../object-lock/worker-fixture";
import type { WorkerPlugin } from "../plugin";
import type { WorkerConfig } from "../request-state";
import type { WorkerApp } from "../types";
import type { DeliveryRecord, WebhookMessage } from "./delivery";
import { sendTestWebhook } from "./test-event";

const WEBHOOK_URL = "https://hooks.example.com/media";
const APP_URL = "https://app-one.example.com/hooks";
const SECRET = "whsec_dGVzdC1ldmVudC1zZWNyZXQtdmFsdWU=";
const TEST_PATH = "/v1/webhook-test";

let received: Array<{ url: string; event: WebhookEvent; isSigned: boolean }>;
let status: number;

beforeEach(() => {
	received = [];
	status = 204;
	vi.spyOn(console, "log").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
		const payload = String(init.body);
		const verification = await verifyWebhookSignature({ payload, headers: init.headers as never, secret: SECRET });
		received.push({ url, event: JSON.parse(payload), isSigned: verification.ok });
		return new Response(null, { status });
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** A route of the operator's own that sends the test to the request's webhook, as in the guide. */
const testRoute = (): WorkerPlugin => {
	const app = new Hono<WorkerApp>().post("/", async (context) => context.json(await sendTestWebhook(context)));
	return { name: "webhook-test-route", routes: [{ path: TEST_PATH, app }] };
};

/** An internal route (before auth, no request webhook) that tests the webhook of a scope a plugin resolves. */
const scopeTestRoute = (): WorkerPlugin => ({
	name: "scope-webhook-test",
	middleware: {
		beforeAuth: [
			async (context, next) => {
				const scope = context.req.path === "/internal/webhook-test" ? context.req.query("scope") : undefined;
				if (scope === undefined) return next();
				return context.json(await sendTestWebhook(context, { scope }));
			},
		],
	},
	resolveWebhookTarget: (_env, scope) => (scope === "app:1" ? { url: APP_URL, secret: SECRET } : null),
});

async function sendTest(config: WorkerConfig | undefined, plugins: WorkerPlugin[] = [testRoute()]) {
	const fixture = lockedFixture({ config, plugins });
	const response = await fixture.send(TEST_PATH, { method: "POST" });
	await fixture.settle();
	return { fixture, response, record: (await response.json()) as DeliveryRecord | null };
}

describe("sendTestWebhook", () => {
	it("sends a signed webhook.test to the request's webhook, whatever events it takes, and returns its record", async () => {
		const { record } = await sendTest({ webhooks: { url: WEBHOOK_URL, secret: SECRET, events: ["media.deleted"] } });

		expect(received).toEqual([
			{ url: WEBHOOK_URL, event: expect.objectContaining({ type: "webhook.test", data: {} }), isSigned: true },
		]);
		expect(record).toMatchObject({
			eventId: received[0].event.id,
			type: "webhook.test",
			scope: "config",
			url: WEBHOOK_URL,
			status: "delivered",
			attempts: 1,
			responseStatus: 204,
		});
	});

	it("makes its one attempt now, even with WEBHOOK_QUEUE bound", async () => {
		const fixture = lockedFixture({
			config: { webhooks: { url: WEBHOOK_URL, secret: SECRET } },
			plugins: [testRoute()],
		});
		const queue = { sendBatch: vi.fn(async (_messages: { body: WebhookMessage }[]) => {}) };
		Object.assign(fixture.env, { WEBHOOK_QUEUE: queue });

		const response = await fixture.send(TEST_PATH, { method: "POST" });

		expect(queue.sendBatch).not.toHaveBeenCalled();
		expect(received).toHaveLength(1);
		expect(await response.json()).toMatchObject({ status: "delivered" });
	});

	it("returns a failed record when the endpoint answers an error, and logs it", async () => {
		status = 500;

		const { fixture, record } = await sendTest({ webhooks: { url: WEBHOOK_URL, secret: SECRET } });

		expect(record).toMatchObject({ status: "failed", attempts: 1, responseStatus: 500, error: "HTTP 500" });
		expect(JSON.parse(fixture.kv.get(`webhook-delivery:${record?.eventId}`) ?? "null")).toEqual(record);
	});

	it("records an unsafe URL as undeliverable without sending to it", async () => {
		const { record } = await sendTest({ webhooks: { url: "http://10.0.0.1/hooks", secret: SECRET } });

		expect(received).toEqual([]);
		expect(record).toMatchObject({ status: "undeliverable", attempts: 0, error: "not https" });
	});

	it("records a request webhook whose scope resolves no secret as undeliverable", async () => {
		const { record } = await sendTest({ webhooks: { scope: "app:9", url: APP_URL } });

		expect(received).toEqual([]);
		expect(record).toMatchObject({ scope: "app:9", status: "undeliverable", attempts: 0 });
	});

	it("returns null without a webhook", async () => {
		const { response, record } = await sendTest(undefined);

		expect(response.status).toBe(200);
		expect(record).toBeNull();
		expect(received).toEqual([]);
	});

	it("tests the webhook of a scope a plugin resolves, and hands the record to onWebhookDelivery", async () => {
		const reported: Array<{ type: string; status: string }> = [];
		const history: WorkerPlugin = {
			name: "history",
			onWebhookDelivery: (_env, { event, record }) => void reported.push({ type: event.type, status: record.status }),
		};
		const fixture = lockedFixture({ plugins: [scopeTestRoute(), history] });

		const response = await fixture.send("/internal/webhook-test?scope=app:1", { method: "POST" });
		const unknown = await fixture.send("/internal/webhook-test?scope=app:2", { method: "POST" });

		expect(received).toEqual([
			{ url: APP_URL, event: expect.objectContaining({ type: "webhook.test" }), isSigned: true },
		]);
		expect(await response.json()).toMatchObject({ scope: "app:1", status: "delivered" });
		expect(await unknown.json()).toBeNull();
		expect(reported).toEqual([{ type: "webhook.test", status: "delivered" }]);
	});
	it.each([
		{ secret: undefined },
		{ secret: "" },
		{ secret: [] },
	])("records a named target with no signing secret ($secret)", async ({ secret }) => {
		const records: DeliveryRecord[] = [];
		const resolveWebhookTarget = vi.fn(() => ({ url: APP_URL, secret }));
		const plugin: WorkerPlugin = {
			...scopeTestRoute(),
			resolveWebhookTarget,
			onWebhookDelivery: (_env, { record }) => {
				records.push(record);
			},
		};
		const fixture = lockedFixture({ plugins: [plugin] });
		const response = await fixture.send("/internal/webhook-test?scope=app:1", { method: "POST" });
		await fixture.settle();
		const record = (await response.json()) as DeliveryRecord;
		expect(resolveWebhookTarget).toHaveBeenCalledTimes(1);
		expect(received).toHaveLength(0);
		expect(record).toMatchObject({ scope: "app:1", status: "undeliverable", attempts: 0 });
		expect(records).toEqual([record]);
		expect(JSON.parse(fixture.kv.get(`webhook-delivery:${record.eventId}`) ?? "null")).toEqual(record);
	});

	it.each(["whsec_!", "whsec_"])("records a malformed signing secret without delivering (%s)", async (secret) => {
		const { fixture, response, record } = await sendTest({ webhooks: { url: WEBHOOK_URL, secret } });
		expect(received).toHaveLength(0);
		expect(response.status).toBe(200);
		expect(record).toMatchObject({ status: "undeliverable", attempts: 0, error: "invalid webhook signing secret" });
		expect(JSON.parse(fixture.kv.get(`webhook-delivery:${record?.eventId}`) ?? "null")).toEqual(record);
	});
});
