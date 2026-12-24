import { describe, expect, it } from "vitest";
import { createWebhookEvent } from "./lifecycle-events";
import { type MediaEvent, MediaEventName } from "./types";
import { authenticateWebhook, handleWebhook, WebhookAuthError } from "./webhook";
import { signWebhook } from "./webhook-signature";

const RECORD_ID = "video-record";

const transcodeComplete: MediaEvent = {
	event: MediaEventName.TRANSCODE_COMPLETE,
	videoId: "vid1",
	duration: 12,
	playlistKey: "master.m3u8",
	thumbnailKey: "thumb.jpg",
};

/** One media record behind the `read` / `patch` callbacks; a field patched to `undefined` is removed. */
function recordStore(initial: Record<string, unknown>) {
	const record: Record<string, unknown> = { ...initial };
	let isRemoved = false;
	return {
		record,
		isRemoved: () => isRemoved,
		remove: async () => {
			isRemoved = true;
		},
		read: async () => (isRemoved ? null : record),
		patch: async (_id: string, fields: Record<string, unknown>) => {
			for (const [name, value] of Object.entries(fields)) {
				if (value === undefined) delete record[name];
				else record[name] = value;
			}
		},
	};
}

describe("handleWebhook", () => {
	it("moves a video transcoded without captions straight to ready", async () => {
		const store = recordStore({ transcodeStatus: "transcoding" });

		await handleWebhook({ event: transcodeComplete, recordId: RECORD_ID, ...store });

		expect(store.record).toMatchObject({ transcodeStatus: "ready", playlistUrl: "master.m3u8", duration: 12 });
	});

	it("waits in captioning while requested captions are pending, then becomes ready", async () => {
		const store = recordStore({ transcodeStatus: "transcoding", captionsPending: true });

		await handleWebhook({ event: transcodeComplete, recordId: RECORD_ID, ...store });
		expect(store.record.transcodeStatus).toBe("captioning");

		const captionsComplete: MediaEvent = { event: MediaEventName.CAPTIONS_COMPLETE, videoId: "vid1", locales: ["en"] };
		await handleWebhook({ event: captionsComplete, recordId: RECORD_ID, ...store });
		expect(store.record).toMatchObject({ transcodeStatus: "ready", captionsPending: false, captionLocales: ["en"] });
	});

	it("becomes ready when the captions arrived before the transcode completed", async () => {
		const store = recordStore({ transcodeStatus: "transcoding", captionsPending: true });

		const captionsComplete: MediaEvent = { event: MediaEventName.CAPTIONS_COMPLETE, videoId: "vid1", locales: ["en"] };
		await handleWebhook({ event: captionsComplete, recordId: RECORD_ID, ...store });
		await handleWebhook({ event: transcodeComplete, recordId: RECORD_ID, ...store });

		expect(store.record).toMatchObject({ transcodeStatus: "ready", captionLocales: ["en"] });
	});
});

const changedAt = (iso: string, lock: { hold: boolean }) =>
	createWebhookEvent(
		"media.changed",
		{ key: "private/image/img1/a.jpg", mediaId: "img1", changes: ["hold"], lock, etag: "e1" },
		new Date(iso),
	);

describe("handleWebhook with a webhook.test", () => {
	it("applies nothing", async () => {
		const store = recordStore({ transcodeStatus: "transcoding" });
		let reads = 0;

		await handleWebhook({
			event: createWebhookEvent("webhook.test", {}),
			recordId: RECORD_ID,
			...store,
			read: async () => {
				reads++;
				return store.read();
			},
		});

		expect(store.record).toEqual({ transcodeStatus: "transcoding" });
		expect(reads).toBe(0);
	});
});

describe("handleWebhook with lifecycle events", () => {
	it("removes the record on media.deleted", async () => {
		const store = recordStore({});
		const event = createWebhookEvent("media.deleted", {
			key: "private/image/img1/a.jpg",
			mediaId: "img1",
			kind: "image",
			visibility: "private",
			reason: "api",
		});

		await handleWebhook({ event, recordId: RECORD_ID, ...store });

		expect(store.isRemoved()).toBe(true);
	});

	it("removes the record on a grant's media.deleted, which names the grant", async () => {
		const store = recordStore({});
		const event = createWebhookEvent("media.deleted", {
			key: "private/file/doc1/a.pdf",
			mediaId: "doc1",
			kind: "file",
			visibility: "private",
			reason: "grant",
			grantId: "dgr_abc",
		});

		await handleWebhook({ event, recordId: RECORD_ID, ...store });

		expect(event.data).toMatchObject({ reason: "grant", grantId: "dgr_abc" });
		expect(store.isRemoved()).toBe(true);
	});

	it("patches the lock on media.changed and ignores an older one arriving after it", async () => {
		const store = recordStore({});

		await handleWebhook({ event: changedAt("2030-01-01T00:00:02Z", { hold: true }), recordId: RECORD_ID, ...store });
		await handleWebhook({ event: changedAt("2030-01-01T00:00:01Z", { hold: false }), recordId: RECORD_ID, ...store });

		expect(store.record).toMatchObject({
			lock: { hold: true },
			etag: "e1",
			lifecycleEventAt: "2030-01-01T00:00:02.000Z",
		});
	});

	it("unwraps a transcode event sent in the envelope", async () => {
		const store = recordStore({ transcodeStatus: "transcoding" });

		await handleWebhook({
			event: createWebhookEvent("transcode.complete", transcodeComplete),
			recordId: RECORD_ID,
			...store,
		});

		expect(store.record.transcodeStatus).toBe("ready");
	});
});

describe("handleWebhook with ordersProcessingEvents", () => {
	const failed: MediaEvent = {
		event: MediaEventName.TRANSCODE_FAILED,
		videoId: "vid1",
		error: "no capacity",
		reason: "capacity",
		retriable: true,
	};
	const envelope = (event: MediaEvent, second: number) =>
		createWebhookEvent(event.event, event, new Date(second * 1000));

	function ordered(initial: Record<string, unknown> = {}) {
		const store = recordStore(initial);
		const apply = (event: Parameters<typeof handleWebhook>[0]["event"]) =>
			handleWebhook({ event, recordId: RECORD_ID, ordersProcessingEvents: true, ...store });
		return { ...store, apply };
	}

	it("ignores a failure older than the completion, and applies a newer one", async () => {
		const { apply, record } = ordered();
		await apply(envelope(transcodeComplete, 20));
		await apply(envelope(failed, 10));
		expect(record).toMatchObject({ transcodeStatus: "ready", transcodeEventAt: "1970-01-01T00:00:20.000Z" });
		await apply(envelope(failed, 30));
		expect(record).toMatchObject({ transcodeStatus: "failed", transcodeEventAt: "1970-01-01T00:00:30.000Z" });
	});

	it("applies an event again when its write failed", async () => {
		const store = recordStore({ transcodeStatus: "transcoding" });
		const event = envelope(transcodeComplete, 20);
		const options = { event, recordId: RECORD_ID, ordersProcessingEvents: true, ...store };
		const failOnTheStatus = async (id: string, { transcodeStatus, ...marks }: Record<string, unknown>) => {
			if (transcodeStatus) throw new Error("the database is down");
			await store.patch(id, marks);
		};
		await expect(handleWebhook({ ...options, patch: failOnTheStatus })).rejects.toThrow("the database is down");
		await handleWebhook(options);
		expect(store.record.transcodeStatus).toBe("ready");
	});

	it("compares captions only with captions, and applies the same event once", async () => {
		const { apply, record } = ordered({ playlistUrl: "master.m3u8" });
		await apply(envelope(failed, 20));
		const captions = envelope({ event: MediaEventName.CAPTIONS_COMPLETE, videoId: "vid1", locales: ["en"] }, 10);
		await apply(captions);
		expect(record).toMatchObject({ captionLocales: ["en"], captionsEventId: captions.id });
		record.captionLocales = ["en", "es"];
		await apply(captions);
		expect(record.captionLocales).toEqual(["en", "es"]);
	});

	it("applies nothing for a download, which has no media to patch", async () => {
		const { apply, record } = ordered({ transcodeStatus: "ready" });
		const link = { id: "dl_1", maxUses: 1 };
		const file = { key: "private/file/abc/report.pdf", mediaId: "abc", kind: "file", visibility: "private" } as const;
		const rejection = { ...file, link, reason: "link_expired" } as const;
		await apply(createWebhookEvent("download.rejected", rejection, new Date(10_000)));
		expect(record).toEqual({ transcodeStatus: "ready" });
	});

	it("applies a bare event as it comes, and stores nothing new when it's off", async () => {
		const { apply, record } = ordered();
		await apply(envelope(transcodeComplete, 20));
		await apply(failed);
		expect(record.transcodeStatus).toBe("failed");

		const store = recordStore({});
		await handleWebhook({ event: envelope(transcodeComplete, 20), recordId: RECORD_ID, ...store });
		expect(record).toHaveProperty("transcodeEventAt");
		expect(store.record).not.toHaveProperty("transcodeEventAt");
	});
});

describe("authenticateWebhook", () => {
	const SIGNING_SECRET = "whsec_c2lnbmluZy1zZWNyZXQtZm9yLXRlc3Rz";
	const event = createWebhookEvent("media.changed", {
		key: "public/file/f1/doc.pdf",
		mediaId: "f1",
		changes: ["replaced"],
		etag: "e2",
	});
	const body = JSON.stringify(event);

	it("returns the envelope of a signed webhook", async () => {
		const headers = await signWebhook({ id: event.id, payload: body, secret: SIGNING_SECRET });

		await expect(authenticateWebhook(body, { signingSecret: SIGNING_SECRET, headers })).resolves.toEqual(event);
	});

	it("refuses a signed webhook whose signature doesn't verify", async () => {
		const headers = await signWebhook({ id: event.id, payload: body, secret: "another-secret" });

		await expect(authenticateWebhook(body, { signingSecret: SIGNING_SECRET, headers })).rejects.toThrow(
			WebhookAuthError,
		);
	});

	it("needs the raw body to verify a signature", async () => {
		const headers = await signWebhook({ id: event.id, payload: body, secret: SIGNING_SECRET });

		await expect(authenticateWebhook(event, { signingSecret: SIGNING_SECRET, headers })).rejects.toThrow("raw body");
	});

	it("still accepts the bearer of a job callback when a signing secret is set", async () => {
		const result = await authenticateWebhook(JSON.stringify(transcodeComplete), {
			authorization: "Bearer worker-secret",
			secret: "worker-secret",
			signingSecret: SIGNING_SECRET,
		});

		expect(result).toEqual(transcodeComplete);
	});

	it("reads the bearer from the headers", async () => {
		const headers = new Headers({ Authorization: "Bearer worker-secret" });

		await expect(authenticateWebhook(transcodeComplete, { secret: "worker-secret", headers })).resolves.toEqual(
			transcodeComplete,
		);
	});

	it("refuses a signed webhook when only the bearer secret is configured", async () => {
		const headers = await signWebhook({ id: event.id, payload: body, secret: SIGNING_SECRET });

		await expect(authenticateWebhook(body, { secret: "worker-secret", headers })).rejects.toThrow(WebhookAuthError);
	});
});
