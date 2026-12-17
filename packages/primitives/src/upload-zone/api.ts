// The upload zone's api: files wait in line and upload a few at a time, each one cancelable, and retried with a fresh
// URL since a pre-signed one may have expired.
import type { FocusRecovery, PrimitiveContext } from "@ui-sdk/core";
import { uploadFileWithProgress } from "../upload-file";
import { createEndAnnouncer } from "./announce-ended";
import { createLineFocus } from "./line-focus";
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
	/** For the parts. Not for apps or agents. */
	internal: {
		/** The upload a file in the zone is, for the file input's removals. */
		idOf: (file: File) => string | undefined;
		/** Takes out a file the file input let go of: the file input tells screen readers about its own changes. */
		forget: (id: string) => void;
		/** Where focus goes when a line, or the button that had it, leaves. */
		lines: FocusRecovery;
		buttons: FocusRecovery;
	};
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
	key: null,
	error: null,
});

export function createUploadZoneApi(context: Context): UploadZoneApi {
	const { store } = context;
	const files = new Map<string, File>();
	// The attempt each uploading file is on: canceling aborts it, and an attempt that isn't current anymore is ignored.
	const attempts = new Map<string, AbortController>();
	const ends = createEndAnnouncer(() => store.get().labels);
	const focus = createLineFocus(context);
	let nextId = 0;
	let isDestroyed = false;

	const uploadOf = (id: string) => store.get().uploads.find((upload) => upload.id === id);
	const patch = (id: string, changes: Partial<UploadZoneUpload>) =>
		store.set({
			uploads: store.get().uploads.map((upload) => (upload.id === id ? { ...upload, ...changes } : upload)),
		});
	const setProgress = (id: string, percent: number) =>
		store.set({ progress: { ...store.get().progress, [id]: percent } });

	const requireUpload = (id: string) => {
		if (store.get().disabled) throw new Error("The upload zone is disabled.");
		const upload = uploadOf(id);
		if (upload) return upload;
		const listed = store.get().uploads.map((other) => `${other.id} (${other.name})`);
		throw new Error(`No upload "${id}". Uploads: ${listed.join(", ") || "none"}.`);
	};
	const stop = (id: string) => {
		attempts.get(id)?.abort();
		attempts.delete(id);
	};
	const drop = (ids: readonly string[]) => {
		focus.leaving(ids);
		for (const id of ids) {
			stop(id);
			files.delete(id);
		}
		const progress = Object.fromEntries(Object.entries(store.get().progress).filter(([id]) => !ids.includes(id)));
		store.set({ uploads: store.get().uploads.filter((upload) => !ids.includes(upload.id)), progress });
	};

	const send = async (file: File, signal: AbortSignal, onProgress: (percent: number) => void) => {
		const { getUploadUrl } = context.options();
		if (!getUploadUrl) throw new Error("The upload zone needs getUploadUrl to know where to upload.");
		const target = await getUploadUrl(file, { signal });
		if (typeof target?.url !== "string") throw new Error("getUploadUrl resolved without a url.");
		// An aborted signal refuses the PUT before it opens.
		await uploadFileWithProgress(target.url, file, { signal, onProgress });
		return target;
	};

	const finish = (id: string, file: File, outcome: Outcome) => {
		const { onComplete, onError } = context.options();
		if ("target" in outcome) {
			patch(id, { status: "done", key: outcome.target.key ?? null });
			setProgress(id, 100);
			pump();
			ends.ended(file.name, true);
			onComplete?.({ id, file, target: outcome.target });
			return;
		}
		const error = asError(outcome.error);
		patch(id, { status: "failed", error: error.message });
		pump();
		ends.ended(file.name, false);
		onError?.({ id, file, error });
	};

	const run = async (id: string, file: File) => {
		const attempt = new AbortController();
		attempts.set(id, attempt);
		patch(id, { status: "uploading", error: null, key: null });
		setProgress(id, 0);
		const isCurrent = () => attempts.get(id) === attempt;
		const outcome: Outcome = await send(file, attempt.signal, (percent) => {
			if (isCurrent()) setProgress(id, percent);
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
		// Labels are an object an app may pass inline, so they're compared here rather than in `sync`, which would
		// see a new one on every render.
		if (options.labels !== previous.labels) store.set({ labels: resolveUploadZoneLabels(options.labels) });
		const isNewLimit = options.concurrency !== previous.concurrency;
		previous = options;
		if (isNewLimit) pump();
	});
	context.onDestroy(() => {
		isDestroyed = true;
		ends.stop();
		for (const id of [...attempts.keys()]) stop(id);
	});

	return {
		add: (incoming) => {
			const picked = [...incoming];
			if (store.get().disabled || picked.length === 0) return;
			const isMultiple = context.options().multiple ?? false;
			if (!isMultiple) drop(store.get().uploads.map((upload) => upload.id));
			const added = (isMultiple ? picked : picked.slice(0, 1)).map((file) => {
				const id = `upload-${++nextId}`;
				files.set(id, file);
				return newUpload(id, file);
			});
			store.set({ uploads: [...store.get().uploads, ...added] });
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
			patch(id, { status: "canceled" });
			setProgress(id, 0);
			pump();
		},
		retry: (id) => {
			const upload = requireUpload(id);
			if (upload.status !== "failed" && upload.status !== "canceled") {
				throw new Error(
					`Upload "${id}" (${upload.name}) is ${upload.status}: only a failed or canceled one can be retried.`,
				);
			}
			patch(id, { status: "queued", error: null });
			setProgress(id, 0);
			pump();
		},
		remove: (id) => {
			const upload = requireUpload(id);
			drop([id]);
			pump();
			ends.removed([upload.name]);
		},
		clear: () => {
			if (store.get().disabled) throw new Error("The upload zone is disabled.");
			const { uploads } = store.get();
			drop(uploads.map((upload) => upload.id));
			ends.removed(uploads.map((upload) => upload.name));
		},
		getState: () => store.get(),
		subscribe: (listener) => store.subscribe(listener),
		fileOf: (id) => files.get(id),
		internal: {
			idOf: (file) => [...files].find(([, held]) => held === file)?.[0],
			forget: (id) => {
				if (!files.has(id)) return;
				drop([id]);
				pump();
			},
			lines: focus.lines,
			buttons: focus.buttons,
		},
	};
}
