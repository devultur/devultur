// The runner sends its report again when it gets no answer, and a queue can refuse a message: the app still hears about
// the end of a job, and can tell a repeated event by its id.
import { createWebhookEvent, isNewerEvent, type WebhookEvent } from "@devultur/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lockedFixture } from "../object-lock/worker-fixture";
import type { WebhookConfig } from "../request-state";
import { clientWebhookKvKey } from "../routes/webhooks";
import { JOB_TICKET_HEADER, signJobTicket } from "../transcode/job-ticket";
import type { WorkerEnv } from "../types";
import type { DeliveryRecord, WebhookMessage } from "./delivery";
import { sendMediaEvents } from "./emit";

const WEBHOOK_URL = "https://hooks.example.com/media";
const webhooks = {
	url: WEBHOOK_URL,
	secret: "whsec_cmVwZWF0ZWQtcmVwb3J0cy10ZXN0LXNlY3JldA==",
	events: [
		"transcode.complete",
		"transcode.failed",
		"transcode.started",
		"transcode.progress",
		"media.deleted",
	] as const,
};
const complete = { event: "transcode.complete", videoId: "vid4", duration: 6 };

let received: WebhookEvent[];
let messageIds: string[];
let destinations: string[];

beforeEach(() => {
	vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
	received = [];
	messageIds = [];
	destinations = [];
	vi.spyOn(console, "log").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
		destinations.push(url);
		messageIds.push((init.headers as Record<string, string>)["webhook-id"]);
		received.push(JSON.parse(String(init.body)));
		return new Response(null, { status: 204 });
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** A queue that refuses the sends `isRefused` names, by their order. */
function queueRefusing(isRefused: (send: number) => boolean) {
	const queued: WebhookMessage[] = [];
	let sends = 0;
	const sendBatch = async (messages: Iterable<{ body: WebhookMessage }>) => {
		if (isRefused(sends++)) throw new Error("queue down");
		for (const { body } of messages) queued.push(body);
	};
	return { queued, binding: { sendBatch } as unknown as WorkerEnv["WEBHOOK_QUEUE"], sends: () => sends };
}

const jobTicket = async (fixture: ReturnType<typeof lockedFixture>) =>
	(await signJobTicket(fixture.env.DELIVERY_SIGN_SECRET, { videoId: "vid4" })).ticket;

async function report(fixture: ReturnType<typeof lockedFixture>, ticket: string, event: Record<string, unknown>) {
	const init = { method: "POST", body: JSON.stringify(event), headers: { [JOB_TICKET_HEADER]: ticket } };
	const response = await fixture.send("/v1/webhooks/transcode", init);
	await fixture.settle();
	return response;
}

describe("a report the runner sends again", () => {
	const fixtureWithWebhook = () =>
		lockedFixture({ config: { webhooks: { ...webhooks, events: [...webhooks.events] } } });

	it("is the same event, and the end of another run is another one", async () => {
		const fixture = fixtureWithWebhook();
		const ticket = await jobTicket(fixture);

		await report(fixture, ticket, complete);
		await report(fixture, ticket, { ...complete, encodeSeconds: 9 });
		await report(fixture, await jobTicket(fixture), complete);

		const ids = received.map(({ id }) => id);
		expect(ids).toHaveLength(3);
		expect(ids[0]).toMatch(/^evt_[0-9a-f]{32}$/);
		expect(ids[1]).toBe(ids[0]);
		expect(ids[2]).not.toBe(ids[0]);
	});

	it.each([
		["the video is being transcoded again", ["transcode.started"]],
		["another run ended", ["transcode.failed"]],
	])("keeps the time of the first report when, by then, %s", async (_name, meanwhile) => {
		const fixture = fixtureWithWebhook();
		const first = await jobTicket(fixture);
		await report(fixture, first, complete);
		vi.advanceTimersByTime(5000);
		const second = await jobTicket(fixture);
		for (const event of meanwhile) await report(fixture, second, { event, videoId: "vid4" });
		vi.advanceTimersByTime(5000);
		await report(fixture, first, complete);
		await report(fixture, second, complete);

		const [ended, between, repeated, endedAgain] = received;
		expect(repeated).toEqual(ended);
		expect(isNewerEvent(repeated, between)).toBe(false);
		expect(isNewerEvent(endedAgain, between)).toBe(true);
	});

	it("reaches the app when KV can't store its time", async () => {
		const fixture = fixtureWithWebhook();
		const { get } = fixture.env.MEDIA_KV;
		fixture.env.MEDIA_KV.get = async (key, type) => {
			if (key.startsWith("transcode-end:")) throw new Error("KV is down");
			return get(key, type);
		};
		expect((await report(fixture, await jobTicket(fixture), complete)).status).toBe(200);
		expect(received).toHaveLength(1);
	});

	it("doesn't make two different reports of a run the same event", async () => {
		const fixture = fixtureWithWebhook();
		const ticket = await jobTicket(fixture);
		const progress = { event: "transcode.progress", videoId: "vid4", totalSegments: 8, phase: "encoding" };

		await report(fixture, ticket, { event: "transcode.started", videoId: "vid4", totalSegments: 8, duration: 6 });
		await report(fixture, ticket, { ...progress, currentSegment: 1 });
		await report(fixture, ticket, { ...progress, currentSegment: 2 });
		await report(fixture, ticket, { event: "transcode.failed", videoId: "vid4", error: "x" });
		await report(fixture, ticket, complete);

		expect(received).toHaveLength(5);
		expect(new Set(received.map(({ id }) => id)).size).toBe(5);
	});

	it("keeps its id on its callbackUrl too, apart from the envelope's: both can go to the same place", async () => {
		const fixture = fixtureWithWebhook();
		fixture.kv.set(clientWebhookKvKey("vid4"), JSON.stringify({ url: "https://app.example.com/hook", credential: "" }));
		const ticket = await jobTicket(fixture);

		await report(fixture, ticket, complete);
		await report(fixture, ticket, complete);

		const [callback, envelope, callbackAgain, envelopeAgain] = messageIds;
		expect(callback).toMatch(/^msg_/);
		expect(envelope).toMatch(/^evt_/);
		expect([callbackAgain, envelopeAgain]).toEqual([callback, envelope]);
	});

	it("reaches the app when the queue is down", async () => {
		const fixture = fixtureWithWebhook();
		const queue = queueRefusing(() => true);
		Object.assign(fixture.env, { WEBHOOK_QUEUE: queue.binding });

		expect((await report(fixture, await jobTicket(fixture), complete)).status).toBe(200);

		expect(queue.sends()).toBe(3);
		expect(received.map(({ type }) => type)).toEqual(["transcode.complete"]);
	});
});

describe("a queue that refuses a batch", () => {
	const deletions = (count: number) =>
		Array.from({ length: count }, (_, index) => {
			const key = `public/image/img${index}/a.jpg`;
			const media = { key, mediaId: `img${index}`, kind: "image", visibility: "public", reason: "api" } as const;
			return createWebhookEvent("media.deleted", media);
		});
	const env = (queue: ReturnType<typeof queueRefusing>) =>
		({ MEDIA_KV: { put: async () => {} }, WEBHOOK_QUEUE: queue.binding }) as unknown as WorkerEnv;
	const own = { ...webhooks, events: [...webhooks.events], scope: "own" };
	/** With the plugins of the consumer, as a request: they resolve the scope again and hear about each delivery. */
	async function send(
		queue: ReturnType<typeof queueRefusing>,
		events: WebhookEvent[],
		now: WebhookConfig | null = own,
	) {
		const records: DeliveryRecord[] = [];
		const plugin = {
			resolveWebhookTarget: () => now,
			onWebhookDelivery: (_env: WorkerEnv, { record }: { record: DeliveryRecord }) => void records.push(record),
		};
		await sendMediaEvents(env(queue), events, { webhooks: own, plugins: [plugin] });
		return records;
	}

	it("gets it again, and nothing goes out twice", async () => {
		const queue = queueRefusing((attempt) => attempt < 2);
		const events = deletions(3);

		await send(queue, events);

		expect(queue.queued.map(({ event }) => event.id)).toEqual(events.map(({ id }) => id));
		expect(received).toEqual([]);
	});

	it("only delivers directly what that batch had", async () => {
		// The first batch goes in; the second is refused on every attempt.
		const queue = queueRefusing((attempt) => attempt > 0);
		const events = deletions(104);

		await send(queue, events);

		expect(queue.queued).toHaveLength(100);
		expect(received.map(({ id }) => id).sort()).toEqual(
			events
				.slice(100)
				.map(({ id }) => id)
				.sort(),
		);
	});

	it("goes where the endpoint is now, and to nobody once it's gone or took the type off", async () => {
		const down = () => queueRefusing(() => true);
		await send(down(), deletions(1), { ...own, url: "https://moved.example.com/media" });
		expect(destinations).toEqual(["https://moved.example.com/media"]);

		expect(await send(down(), deletions(1), null)).toMatchObject([{ status: "undeliverable" }]);
		expect(await send(down(), deletions(1), { ...own, events: ["media.changed"] })).toEqual([]);
		expect(destinations).toHaveLength(1);
	});

	it("records what doesn't fit in the direct attempts", async () => {
		const records = await send(
			queueRefusing(() => true),
			deletions(12),
		);
		expect(records.filter(({ status }) => status === "delivered")).toHaveLength(10);
		const dropped = records.filter(({ status }) => status === "dropped");
		expect(dropped).toHaveLength(2);
		expect(dropped[0].error).toContain("refused");
	});

	it("is told to a caller that can send it again", async () => {
		const queue = queueRefusing(() => true);
		await expect(sendMediaEvents(env(queue), deletions(1), { webhooks: own })).rejects.toThrow("queue down");
		expect(received).toEqual([]);
	});

	it("doesn't use up the time of the direct attempts when it hangs", async () => {
		vi.useFakeTimers();
		const binding = { sendBatch: () => new Promise<never>(() => {}) } as unknown as WorkerEnv["WEBHOOK_QUEUE"];
		const sending = send({ ...queueRefusing(() => true), binding }, deletions(1_000));
		// The runtime cancels it at 30 s.
		await vi.advanceTimersByTimeAsync(12_000);
		expect(received).toHaveLength(10);
		await sending;
	});
});
