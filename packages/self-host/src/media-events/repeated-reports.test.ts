// The runner sends its report again when it gets no answer, and a queue can refuse a message: the app still hears about
// the end of a job, and can tell a repeated event by its id.
import { createWebhookEvent, type WebhookEvent } from "@devultur/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lockedFixture } from "../object-lock/worker-fixture";
import { JOB_TICKET_HEADER, signJobTicket } from "../transcode/job-ticket";
import type { WorkerEnv } from "../types";
import type { WebhookMessage } from "./delivery";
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

beforeEach(() => {
	vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
	received = [];
	vi.spyOn(console, "log").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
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
	const send = (queue: ReturnType<typeof queueRefusing>, events: WebhookEvent[]) =>
		sendMediaEvents(env(queue), events, { webhooks: { ...webhooks, events: [...webhooks.events], scope: "own" } });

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
});
