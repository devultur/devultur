import { createWebhookEvent, type MediaEvent } from "@devultur/core";
import { describe, expect, it, vi } from "vitest";
import { memoryDb } from "./memory-db";

// `handleWebhookEvent` for real, against an in-memory database: transcode and captions events arrive unordered.
vi.mock("../src/component/_generated/api", () => ({ api: {}, internal: {} }));
vi.mock("../src/component/_generated/server", () => {
	const definition = (fn: unknown) => fn;
	return {
		env: {},
		action: definition,
		internalAction: definition,
		internalMutation: definition,
		internalQuery: definition,
		mutation: definition,
		query: definition,
	};
});

type Handler = (ctx: unknown, args: unknown) => Promise<unknown>;
const { handleWebhookEvent } = (await import("../src/component/public")) as unknown as Record<
	string,
	{ handler: Handler }
>;

const complete: MediaEvent = {
	event: "transcode.complete",
	videoId: "vid1",
	duration: 9,
	playlistKey: "p.m3u8",
	thumbnailKey: "t.jpg",
};
const failed: MediaEvent = {
	event: "transcode.failed",
	videoId: "vid1",
	error: "no capacity",
	reason: "capacity",
	retriable: true,
};
const captionsComplete: MediaEvent = { event: "captions.complete", videoId: "vid1", locales: ["en"] };

async function withVideo() {
	const db = memoryDb();
	await db.insert("media", { key: "vid1", type: "video", filename: "clip.mp4", createdAt: 0 });
	const applyBare = (event: MediaEvent) => handleWebhookEvent?.handler({ db }, event);
	const apply = (event: MediaEvent, second: number) => {
		const { id, occurredAt, data } = createWebhookEvent(event.event, event, new Date(second * 1000));
		return deliver(data, { id, occurredAt });
	};
	const deliver = (data: MediaEvent, envelope: { id: string; occurredAt: string }) =>
		handleWebhookEvent?.handler({ db }, { ...data, envelope });
	const record = () =>
		db
			.query("media")
			.withIndex("by_key", (q) => q.eq("key", "vid1"))
			.first();
	const recreateAt = async (second: number) => {
		const current = await record();
		await db.patch(current!._id, { createdAt: second * 1000 });
	};
	return { apply, applyBare, deliver, record, recreateAt };
}

describe("handleWebhookEvent", () => {
	it("ignores the failure of an earlier run that comes after a later one completed", async () => {
		const { apply, record } = await withVideo();
		await apply(complete, 20);
		await apply(failed, 10);
		expect(await record()).toMatchObject({ transcodeStatus: "ready", playlistUrl: "p.m3u8" });
		expect(await record()).not.toHaveProperty("transcodeError");
	});

	it("applies a later run over an earlier one", async () => {
		const { apply, record } = await withVideo();
		await apply(failed, 10);
		await apply(complete, 20);
		expect(await record()).toMatchObject({ transcodeStatus: "ready" });
		expect((await record())?.transcodeError).toBeUndefined();
	});

	it("ignores captions older than the last ones", async () => {
		const { apply, record } = await withVideo();
		await apply({ ...captionsComplete, locales: ["en", "es"] }, 20);
		await apply(captionsComplete, 10);
		expect(await record()).toMatchObject({ captionLocales: ["en", "es"] });
	});

	it("doesn't compare captions with the transcode", async () => {
		const { apply, record } = await withVideo();
		await apply(complete, 20);
		await apply(captionsComplete, 10);
		expect(await record()).toMatchObject({ captionLocales: ["en"], captionsPending: false });
	});

	it("applies a job's bare callback as it comes, since it doesn't say when it happened", async () => {
		const { apply, applyBare, record } = await withVideo();
		await apply(complete, 20);
		await applyBare(failed);
		expect(await record()).toMatchObject({ transcodeStatus: "failed" });
	});

	it("applies the same event once, however many times it's delivered", async () => {
		const { applyBare, deliver, record } = await withVideo();
		const envelope = { id: "evt_1", occurredAt: new Date(10_000).toISOString() };
		await deliver(failed, envelope);
		await applyBare(complete);
		await deliver(failed, envelope);
		expect(await record()).toMatchObject({ transcodeStatus: "ready" });
	});

	it("can't tell that a failure is old when the completion only came as a bare callback", async () => {
		const { apply, applyBare, record } = await withVideo();
		await applyBare(complete);
		await apply(failed, 10);
		// Why the README asks to list both types in the webhook.
		expect(await record()).toMatchObject({ transcodeStatus: "failed" });
	});

	it("ignores what happened before the record was created, except a completion", async () => {
		const { apply, record, recreateAt } = await withVideo();
		await recreateAt(100);
		await apply(failed, 50);
		await apply({ ...captionsComplete, locales: ["fr"] }, 50);
		expect(await record()).not.toHaveProperty("transcodeStatus");
		await apply(complete, 60);
		expect(await record()).toMatchObject({ transcodeStatus: "ready" });
	});
});
