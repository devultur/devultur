// What the upload zone primitive takes and keeps.
import type { UploadZoneController } from "./upload-zone";

/** Where a file goes: the URL to PUT it to, and the key it's stored under. Anything else comes back in `onComplete`. */
export interface UploadTarget {
	url: string;
	key?: string;
	[field: string]: unknown;
}

export type UploadStatus = "queued" | "uploading" | "done" | "failed" | "canceled";

/** One file in the zone, as its parts and an agent see it. */
export interface UploadZoneUpload {
	/** Stable while it's in the zone: `cancel`, `retry` and `remove` take it. */
	id: string;
	name: string;
	/** In bytes. */
	size: number;
	type: string;
	status: UploadStatus;
	/** The stored key, once it's done. */
	key: string | null;
	/** Why it failed. */
	error: string | null;
}

export interface UploadZoneLabels {
	/** Accessible name of the zone. */
	zone: string;
	/** Accessible name of the list of uploads. */
	uploads: string;
	/** The default drop zone's text, before its button. */
	dropzone: string;
	/** The default button that opens the file picker. */
	browse: string;
	/** Each status, as a line shows it. */
	queued: string;
	uploading: string;
	done: string;
	failed: string;
	canceled: string;
	/** The buttons' text… */
	cancel: string;
	retry: string;
	remove: string;
	/** …and their accessible names, with the file's. */
	cancelFile: (name: string) => string;
	retryFile: (name: string) => string;
	removeFile: (name: string) => string;
	/** The progress bar's accessible name. */
	progressFile: (name: string) => string;
	/** What screen readers hear as uploads end or leave: the files that did together, in one message. */
	uploaded: (names: string[]) => string;
	uploadFailed: (names: string[]) => string;
	removed: (names: string[]) => string;
	/** What they hear as the file input takes files or turns some down, unless its `announcement` says otherwise. */
	accepted: (count: number) => string;
	rejected: (count: number) => string;
}

export const defaultUploadZoneLabels: UploadZoneLabels = {
	zone: "File upload",
	uploads: "Uploads",
	dropzone: "Drop files here, or",
	browse: "Browse files",
	queued: "Waiting",
	uploading: "Uploading",
	done: "Uploaded",
	failed: "Failed",
	canceled: "Canceled",
	cancel: "Cancel",
	retry: "Retry",
	remove: "Remove",
	cancelFile: (name) => `Cancel uploading ${name}`,
	retryFile: (name) => `Retry uploading ${name}`,
	removeFile: (name) => `Remove ${name}`,
	progressFile: (name) => `Uploading ${name}`,
	uploaded: (names) => (names.length === 1 ? `${names[0]} uploaded.` : `${names.length} files uploaded.`),
	uploadFailed: (names) =>
		names.length === 1 ? `${names[0]} failed to upload.` : `${names.length} files failed to upload.`,
	removed: (names) => (names.length === 1 ? `${names[0]} removed.` : `${names.length} files removed.`),
	accepted: (count) => (count === 1 ? "1 file accepted." : `${count} files accepted.`),
	rejected: (count) => (count === 1 ? "1 file rejected." : `${count} files rejected.`),
};

export interface UploadZoneOptions {
	/**
	 * Where to upload a file, like your server's `createUploadUrl`: resolves with the URL to PUT it to and its key.
	 * `signal` aborts when the upload is canceled or the zone goes.
	 */
	getUploadUrl?: (file: File, context: { signal: AbortSignal }) => Promise<Pick<UploadTarget, "url" | "key">>;
	/** A file is stored: its key and everything `getUploadUrl` returned. */
	onComplete?: (upload: { id: string; file: File; target: UploadTarget }) => void;
	/** An upload failed: the URL request or the PUT. A canceled one doesn't call it. */
	onError?: (failure: { id: string; file: File; error: Error }) => void;
	/**
	 * Takes more than one file. Without it, a new file replaces the one in the zone, canceling it if it's uploading.
	 * @defaultValue false
	 */
	multiple?: boolean;
	/**
	 * How many files upload at once; the rest wait in line.
	 * @defaultValue 3
	 */
	concurrency?: number;
	/** Takes no files, and its buttons and api change nothing. Uploads under way go on. */
	disabled?: boolean;
	labels?: Partial<UploadZoneLabels>;
	/** Drives it from outside its parts: `createUploadZoneController()`. */
	controller?: UploadZoneController;
}

export interface UploadZoneState {
	/** In the order they were added. */
	uploads: UploadZoneUpload[];
	/** How much of each upload was sent, 0 to 100, by id. Live: a tick renders only that upload's line. */
	progress: Record<string, number>;
	disabled: boolean;
	labels: UploadZoneLabels;
}

/** What a line's parts render from: its upload, its file for a preview, and the zone's labels. */
export interface UploadZoneItemState extends UploadZoneUpload {
	/** Sent so far, 0 to 100. */
	percent: number;
	file: File | null;
	/** Waiting or uploading: it can be canceled. */
	isActive: boolean;
	labels: UploadZoneLabels;
}

export const DEFAULT_CONCURRENCY = 3;

export const isActive = (upload: UploadZoneUpload) => upload.status === "queued" || upload.status === "uploading";

export const resolveUploadZoneLabels = (labels?: Partial<UploadZoneLabels>): UploadZoneLabels => ({
	...defaultUploadZoneLabels,
	...labels,
});

export const initialUploadZoneState = (options: UploadZoneOptions): UploadZoneState => ({
	uploads: [],
	progress: {},
	disabled: options.disabled ?? false,
	labels: resolveUploadZoneLabels(options.labels),
});
