import { isBearerOf } from "./bearer";
import {
	isDownloadEvent,
	isMediaLifecycleEvent,
	isNewerEvent,
	isWebhookEvent,
	isWebhookTestEvent,
	type MediaLifecycleEvent,
	type WebhookEvent,
} from "./lifecycle-events";
import { type MediaEvent, MediaEventName, MediaStatus, type SignedWebhookVerifyOptions } from "./types";
import { verifyWebhookSignature, WEBHOOK_SIGNATURE_HEADER } from "./webhook-signature";

type PatchFn = (id: string, fields: Record<string, unknown>) => Promise<void>;
type ReadFn = (id: string) => Promise<Record<string, unknown> | null>;
type RemoveFn = (id: string) => Promise<void>;

interface HandleWebhookOptions {
	/** A bare transcode or captions event, or an envelope (lifecycle, or a transcode or captions one). */
	event: MediaEvent | WebhookEvent;
	recordId: string;
	patch: PatchFn;
	read: ReadFn;
	/** Deletes the record, on `media.deleted`. Omitted: a `media.deleted` changes nothing. */
	remove?: RemoveFn;
	/**
	 * Ignores a transcode or captions event older than the last one of its kind applied to the record, so a
	 * `transcode.failed` that is retried can't undo a later `transcode.complete`. It keeps the time and the id of that last
	 * event in your record: `transcodeEventAt`, `transcodeEventId`, `captionsEventAt` and `captionsEventId`, all strings.
	 * Default: false, and events are applied as they come. An event of a `callbackUrl` doesn't say when it happened, so
	 * it's always applied.
	 */
	ordersProcessingEvents?: boolean;
}

/** Record fields holding the `occurredAt` and `id` of the last lifecycle event applied to it (events arrive unordered). */
export const LIFECYCLE_EVENT_AT_FIELD = "lifecycleEventAt";
export const LIFECYCLE_EVENT_ID_FIELD = "lifecycleEventId";

/**
 * Applies a media Worker event to your media record through `read` / `patch` (and `remove`).
 *
 * `transcode.complete` waits in "captioning" only when the record has `captionsPending: true` (set it when you
 * request captions); otherwise the video goes straight to "ready". `captions.complete` clears `captionsPending`.
 *
 * Lifecycle events: `media.deleted` removes the record; `media.changed` patches its `lock` and `etag`. One older than
 * the last one applied (the record's `lifecycleEventAt`, ties broken by `lifecycleEventId`) is ignored. Deduplicating
 * by the event's `id` is the caller's. A `webhook.test` or a `download.*` applies nothing. Transcode and captions events
 * are applied as they come, unless you turn on `ordersProcessingEvents`.
 */
export async function handleWebhook(options: HandleWebhookOptions): Promise<void> {
	const { event } = options;
	if (isWebhookTestEvent(event) || isDownloadEvent(event)) return;
	if (isMediaLifecycleEvent(event)) return applyLifecycleEvent(event, options);
	if (!isWebhookEvent(event)) return applyMediaEvent(event, options);
	const mediaEvent = event.data as MediaEvent;
	if (!options.ordersProcessingEvents) return applyMediaEvent(mediaEvent, options);
	const mark = await turnMarkOf(event, mediaEvent, options);
	if (!mark) return;
	// In the same write as the event: marked first, one whose write fails would be ignored when it's sent again.
	const patch: PatchFn = (id, fields) => options.patch(id, { ...fields, ...mark });
	await applyMediaEvent(mediaEvent, { ...options, patch });
}

/** The last event that the record says was applied to it, of the kind of those fields. */
function lastAppliedIn(record: Record<string, unknown>, atField: string, idField: string) {
	const { [atField]: occurredAt, [idField]: id } = record;
	if (typeof occurredAt !== "string") return undefined;
	return { occurredAt, ...(typeof id === "string" ? { id } : {}) };
}

/** The fields that note the event as the last of its kind, or null when a newer one was applied. Captions run apart from the transcode. */
async function turnMarkOf(
	{ occurredAt, id }: WebhookEvent,
	mediaEvent: MediaEvent,
	{ recordId, read }: HandleWebhookOptions,
): Promise<Record<string, unknown> | null> {
	const kind = mediaEvent.event.startsWith("captions.") ? "captions" : "transcode";
	const atField = `${kind}EventAt`;
	const idField = `${kind}EventId`;
	const record = await read(recordId);
	if (record && !isNewerEvent({ occurredAt, id }, lastAppliedIn(record, atField, idField))) return null;
	return { [atField]: occurredAt, [idField]: id };
}

async function applyLifecycleEvent(event: MediaLifecycleEvent, options: HandleWebhookOptions): Promise<void> {
	const { recordId, patch, read, remove } = options;
	const record = await read(recordId);
	if (!record) return;
	if (!isNewerEvent(event, lastAppliedIn(record, LIFECYCLE_EVENT_AT_FIELD, LIFECYCLE_EVENT_ID_FIELD))) return;
	if (event.type === "media.deleted") {
		await remove?.(recordId);
		return;
	}
	const { changes, lock, etag } = event.data;
	const isLockChange = changes.includes("lock") || changes.includes("hold");
	await patch(recordId, {
		...(isLockChange ? { lock } : {}),
		etag,
		[LIFECYCLE_EVENT_AT_FIELD]: event.occurredAt,
		[LIFECYCLE_EVENT_ID_FIELD]: event.id,
	});
}

async function applyMediaEvent(event: MediaEvent, { recordId, patch, read }: HandleWebhookOptions): Promise<void> {
	switch (event.event) {
		case MediaEventName.TRANSCODE_STARTED:
			await patch(recordId, {
				transcodeStatus: MediaStatus.TRANSCODING,
				transcodeProgress: { current: 0, total: event.totalSegments },
				transcodeError: undefined,
				duration: event.duration,
			});
			break;

		case MediaEventName.TRANSCODE_PROGRESS:
			await patch(recordId, {
				transcodeProgress: { current: event.currentSegment, total: event.totalSegments, phase: event.phase },
			});
			break;

		case MediaEventName.TRANSCODE_COMPLETE: {
			// Wait in "captioning" only for requested captions that haven't arrived; without them, ready right away.
			const record = await read(recordId);
			const isWaitingForCaptions = record?.captionsPending === true;
			await patch(recordId, {
				transcodeStatus: isWaitingForCaptions ? MediaStatus.CAPTIONING : MediaStatus.READY,
				transcodeProgress: undefined,
				duration: event.duration,
				playlistUrl: event.playlistKey,
				thumbnailKey: event.thumbnailKey,
				// Preset outputs (MP4, variants, poster): only come with config presets or inline specs.
				...(event.renditions ? { renditions: event.renditions } : {}),
				...(event.posterUrls ? { posterUrls: event.posterUrls } : {}),
				...(event.hasAudio !== undefined ? { hasAudio: event.hasAudio } : {}),
				...(event.storyboardKey ? { storyboardKey: event.storyboardKey } : {}),
			});
			break;
		}

		case MediaEventName.CAPTIONS_COMPLETE: {
			const record = await read(recordId);
			const hasPlaylist = !!record?.playlistUrl;
			await patch(recordId, {
				transcodeStatus: hasPlaylist ? MediaStatus.READY : MediaStatus.TRANSCODING,
				captionLocales: event.locales,
				captionsPending: false,
			});
			break;
		}

		case MediaEventName.TRANSCODE_FAILED:
		case MediaEventName.CAPTIONS_FAILED:
			await patch(recordId, {
				transcodeStatus: MediaStatus.FAILED,
				transcodeError: event.error,
				transcodeProgress: undefined,
			});
			break;
	}
}

/** A webhook that isn't authorized: a missing or wrong bearer, or a signature that doesn't verify. */
export class WebhookAuthError extends Error {
	constructor(message = "Unauthorized webhook.") {
		super(message);
		this.name = "WebhookAuthError";
	}
}

/**
 * Authenticates a webhook from the media Worker and returns its payload. A request with a `webhook-signature` header
 * is verified against `signingSecret` (the payload must be the raw body); any other one needs `Bearer <secret>`.
 * Throws a {@link WebhookAuthError} when it isn't authorized. Fails closed: without the matching secret nothing is accepted.
 */
export async function authenticateWebhook(
	payload: unknown,
	options: SignedWebhookVerifyOptions,
): Promise<MediaEvent | WebhookEvent> {
	const signature = headerOf(options.headers, WEBHOOK_SIGNATURE_HEADER);
	if (signature && options.signingSecret) {
		if (typeof payload !== "string") {
			throw new WebhookAuthError("A signed webhook is verified against its raw body (a string).");
		}
		const verification = await verifyWebhookSignature({
			payload,
			headers: options.headers ?? {},
			secret: options.signingSecret,
			toleranceSeconds: options.toleranceSeconds,
		});
		if (!verification.ok) throw new WebhookAuthError(`Unauthorized webhook (${verification.reason}).`);
		return JSON.parse(payload) as WebhookEvent;
	}
	const authorization = options.authorization ?? headerOf(options.headers, "authorization");
	if (!isBearerOf(authorization ?? null, options.secret)) {
		throw new WebhookAuthError();
	}
	const event = typeof payload === "string" ? JSON.parse(payload) : payload;
	return event as MediaEvent;
}

function headerOf(headers: SignedWebhookVerifyOptions["headers"], name: string): string | undefined {
	if (!headers) return undefined;
	if (headers instanceof Headers) return headers.get(name) ?? undefined;
	return Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? undefined;
}

export function createHTTPWebhookHandler(options: { secret: string }) {
	return {
		handler: async (_ctx: unknown, request: Request) => {
			if (!isBearerOf(request.headers.get("Authorization"), options.secret)) {
				return new Response("Unauthorized", { status: 401 });
			}
			const event = (await request.json()) as MediaEvent;
			return { event };
		},
	};
}
