// The upload zone's api: files wait in line and upload a few at a time, each one cancelable, and retried with a fresh
// URL since a pre-signed one may have expired.
import { announce, type PrimitiveContext } from "@ui-sdk/core";
import { uploadFileWithProgress } from "../upload-file";
import {
	DEFAULT_CONCURRENCY,
	isActive,
	resolveUploadZoneLabels,
	type UploadTarget,
	type UploadZoneOptions,
	type UploadZoneState,
	type UploadZoneUpload,
} from "./state";

export interface UploadZoneApi {
	/** Uploads the files: they join the line (or, without `multiple`, the first replaces what the zone has). */
	add: (files: readonly File[] | FileList) => void;
	/** Stops a waiting or uploading file; it stays in the list, and `retry` starts it again. */
	cancel: (id: string) => void;
	/** Uploads a failed or canceled file again, with a new URL. */
	retry: (id: string) => void;
	/** Takes a file out of the list, canceling it if it's uploading. A stored file stays stored. */
	remove: (id: string) => void;
	/** Takes every file out, canceling the ones uploading. */
	clear: () => void;
	/** The zone's state now. Through a controller, undefined until the zone mounts. */
	getState: () => UploadZoneState;
	/** Calls `listener` on every change, like a file's progress. A controller's own `subscribe` follows the zone. */
	subscribe: (listener: () => void) => () => void;
	/** The file behind an upload, for a preview. */
	fileOf: (id: string) => File | undefined;
}

type Context = PrimitiveContext<UploadZoneOptions, UploadZoneState, string>;
type Outcome = { target: UploadTarget } | { error: unknown };

const asError = (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause)));

const newUpload = (id: string, file: File): UploadZoneUpload => ({
	id,
	name: file.name,
	size: file.size,
	type: file.type,
	status: "queued",
	percent: 0,
	key: null,
	error: null,
});

export function createUploadZoneApi(context: Context): UploadZoneApi {
	const { store } = context;
	const files = new Map<string, File>();
	// The attempt each uploading file is on: canceling aborts it, and an attempt that isn't current anymore is ignored.
	const attempts = new Map<string, AbortController>();
	let nextId = 0;
	let isDestroyed = false;

	const labels = () => store.get().labels;
	const uploadOf = (id: string) => store.get().uploads.find((upload) => upload.id === id);
	const patch = (id: string, changes: Partial<UploadZoneUpload>) =>
		store.set({
			uploads: store.get().uploads.map((upload) => (upload.id === id ? { ...upload, ...changes } : upload)),
		});

	const requireUpload = (id: string) => {
		const upload = uploadOf(id);
		if (upload) return upload;
		const listed = store.get().uploads.map((other) => `${other.id} (${other.name})`);
		throw new Error(`No upload "${id}". Uploads: ${listed.join(", ") || "none"}.`);
	};
	const stop = (id: string) => {
		attempts.get(id)?.abort();
		attempts.delete(id);
	};

	const send = async (file: File, signal: AbortSignal, onProgress: (percent: number) => void) => {
		const { getUploadUrl } = context.options();
		if (!getUploadUrl) throw new Error("The upload zone needs getUploadUrl to know where to upload.");
		const target = await getUploadUrl(file, { signal });
		if (typeof target?.url !== "string") throw new Error("getUploadUrl resolved without a url.");
		signal.throwIfAborted();
		await uploadFileWithProgress(target.url, file, { signal, onProgress });
		return target;
	};

	const finish = (id: string, file: File, outcome: Outcome) => {
		const { onComplete, onError } = context.options();
		if ("target" in outcome) {
			patch(id, { status: "done", percent: 100, key: outcome.target.key ?? null });
			pump();
			announce(labels().uploaded(file.name));
			onComplete?.({ id, file, target: outcome.target });
			return;
		}
		const error = asError(outcome.error);
		patch(id, { status: "failed", error: error.message });
		pump();
		announce(labels().uploadFailed(file.name));
		onError?.({ id, file, error });
	};

	const run = async (id: string, file: File) => {
		const attempt = new AbortController();
		attempts.set(id, attempt);
		patch(id, { status: "uploading", percent: 0, error: null, key: null });
		const isCurrent = () => attempts.get(id) === attempt;
		const outcome: Outcome = await send(file, attempt.signal, (percent) => {
			if (isCurrent()) patch(id, { percent });
		}).then(
			(target) => ({ target }),
			(error: unknown) => ({ error }),
		);
		// Canceled, removed or retried meanwhile: that already moved the line on.
		if (!isCurrent()) return;
		attempts.delete(id);
		finish(id, file, outcome);
	};

	// Starts waiting files, in order, while fewer than `concurrency` are uploading.
	function pump() {
		if (isDestroyed) return;
		const limit = Math.max(1, Math.floor(context.options().concurrency ?? DEFAULT_CONCURRENCY));
		for (const upload of store.get().uploads) {
			if (attempts.size >= limit) return;
			const file = files.get(upload.id);
			if (upload.status === "queued" && file) void run(upload.id, file);
		}
	}

	let previous = context.options();
	context.onOptions((options) => {
		if (options.labels !== previous.labels) store.set({ labels: resolveUploadZoneLabels(options.labels) });
		if (options.disabled !== previous.disabled) store.set({ disabled: options.disabled ?? false });
		const isNewLimit = options.concurrency !== previous.concurrency;
		previous = options;
		if (isNewLimit) pump();
	});
	context.onDestroy(() => {
		isDestroyed = true;
		for (const id of [...attempts.keys()]) stop(id);
	});

	return {
		add: (incoming) => {
			const picked = [...incoming];
			if (store.get().disabled || picked.length === 0) return;
			const isMultiple = context.options().multiple ?? false;
			const kept = isMultiple ? store.get().uploads : [];
			if (!isMultiple) for (const upload of store.get().uploads) stop(upload.id);
			if (!isMultiple) files.clear();
			const added = (isMultiple ? picked : picked.slice(0, 1)).map((file) => {
				const id = `upload-${++nextId}`;
				files.set(id, file);
				return newUpload(id, file);
			});
			store.set({ uploads: [...kept, ...added] });
			pump();
		},
		cancel: (id) => {
			const upload = requireUpload(id);
			if (!isActive(upload)) {
				throw new Error(
					`Upload "${id}" (${upload.name}) is ${upload.status}: only a waiting or uploading one can be canceled.`,
				);
			}
			stop(id);
			patch(id, { status: "canceled", percent: 0 });
			pump();
		},
		retry: (id) => {
			const upload = requireUpload(id);
			if (upload.status !== "failed" && upload.status !== "canceled") {
				throw new Error(
					`Upload "${id}" (${upload.name}) is ${upload.status}: only a failed or canceled one can be retried.`,
				);
			}
			patch(id, { status: "queued", percent: 0, error: null });
			pump();
		},
		remove: (id) => {
			requireUpload(id);
			stop(id);
			files.delete(id);
			store.set({ uploads: store.get().uploads.filter((upload) => upload.id !== id) });
			pump();
		},
		clear: () => {
			for (const id of [...attempts.keys()]) stop(id);
			files.clear();
			store.set({ uploads: [] });
		},
		getState: () => store.get(),
		subscribe: (listener) => store.subscribe(listener),
		fileOf: (id) => files.get(id),
	};
}
