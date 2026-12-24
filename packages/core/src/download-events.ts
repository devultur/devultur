// Events of a download link (`/v1/download/{id}`): who a link was for is in its `metadata`, and these say when it was
// used, how much of the file went out, and when it was turned down. A link can carry a file to somebody with no
// account, so its use leaves no other trace in your app.
//
// They travel in the envelope of the media lifecycle events. An endpoint gets them only when it lists them.
import type { MediaEventKind, WebhookEnvelope } from "./lifecycle-events";
import type { Visibility } from "./media";

export const DownloadEventName = {
	STARTED: "download.started",
	FINISHED: "download.finished",
	REJECTED: "download.rejected",
} as const;

export type DownloadEventType = (typeof DownloadEventName)[keyof typeof DownloadEventName];

/** The link of the event. */
export interface DownloadEventLink {
	/** `DownloadLink.id`. While the link has uses left, it opens the file: it's the last part of its URL. Don't log it. */
	id: string;
	maxUses: number;
	/** The metadata the link was created with: who it was for, not proof of who opened it. */
	metadata?: Record<string, string>;
	/** Public id (`dgr_…`) of the download grant that issued the link. */
	grantId?: string;
}

interface DownloadData {
	/** Virtual key of the file (`{visibility}/{kind}/{id}/…`). */
	key: string;
	/** The media id (`DevulturMedia.id`); for an asset, its key. */
	mediaId: string;
	kind: MediaEventKind;
	visibility: Visibility;
	link: DownloadEventLink;
}

/** The link was used, and the file started to go out. */
export interface DownloadStartedData extends DownloadData {
	/** Which use of the link this is, from 1. With the link's `id`, it pairs a `download.finished` with its start. */
	use: number;
	/** Size of the whole file, in bytes. */
	size: number;
	/** First and last byte asked for, when it wasn't the whole file. */
	range?: { start: number; end: number };
}

/** The answer ended. */
export interface DownloadFinishedData extends DownloadStartedData {
	/**
	 * Every byte of the answer went out: of the whole file only when `bytesSent` is its `size`, and it isn't proof that
	 * they arrived. `false`: the client left before the end, or the connection was cut.
	 */
	isComplete: boolean;
	/**
	 * Bytes that the Worker handed over. In a download that was cut, some megabytes of them may not have arrived. Missing
	 * when one over 512 MiB was cut: those aren't counted one by one (unless the file is encrypted).
	 */
	bytesSent?: number;
}

/**
 * Why the link gave no file: `link_used` (no uses left), `link_expired`, `file_deleted`, `file_expired`, or
 * `not_served` (a range outside the file, or a file that couldn't be decrypted). All but the first two spent a use.
 */
export type DownloadRejection = "link_used" | "link_expired" | "file_deleted" | "file_expired" | "not_served";

/** Somebody opened the link and got no file. Each link reports `link_used` and `link_expired` once. */
export interface DownloadRejectedData extends DownloadData {
	reason: DownloadRejection;
}

export type DownloadStartedEvent = WebhookEnvelope<"download.started", DownloadStartedData>;
export type DownloadFinishedEvent = WebhookEnvelope<"download.finished", DownloadFinishedData>;
export type DownloadRejectedEvent = WebhookEnvelope<"download.rejected", DownloadRejectedData>;
export type DownloadEvent = DownloadStartedEvent | DownloadFinishedEvent | DownloadRejectedEvent;
