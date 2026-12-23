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
		return handleWebhookEvent?.handler({ db }, { ...data, envelope: { id, occurredAt } });
	};
	const record = () =>
		db
			.query("media")
			.withIndex("by_key", (q) => q.eq("key", "vid1"))
			.first();
	return { apply, applyBare, record };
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
});
