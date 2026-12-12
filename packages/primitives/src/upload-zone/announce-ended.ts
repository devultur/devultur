// What screen readers hear as uploads end or leave the list. ui-sdk's live region keeps only the last message of a
// burst, so what happens close together is told in one message: "3 files uploaded. photo.png failed to upload."
import { announce } from "@ui-sdk/core";
import type { UploadZoneLabels } from "./state";

/** How long it waits for other uploads to end before it speaks. */
export const ANNOUNCE_WINDOW_MS = 250;

export function createEndAnnouncer(labels: () => UploadZoneLabels) {
	let removed: string[] = [];
	let uploaded: string[] = [];
	let failed: string[] = [];
	let timer: ReturnType<typeof setTimeout> | undefined;

	const flush = () => {
		timer = undefined;
		const messages = [
			removed.length > 0 ? labels().removed(removed) : "",
			uploaded.length > 0 ? labels().uploaded(uploaded) : "",
			failed.length > 0 ? labels().uploadFailed(failed) : "",
		].filter(Boolean);
		const hasFailed = failed.length > 0;
		removed = [];
		uploaded = [];
		failed = [];
		// A failure asks for attention: it interrupts.
		announce(messages.join(" "), { priority: hasFailed ? "assertive" : "polite" });
	};

	const later = () => {
		timer ??= setTimeout(flush, ANNOUNCE_WINDOW_MS);
	};

	return {
		ended: (name: string, isDone: boolean) => {
			(isDone ? uploaded : failed).push(name);
			later();
		},
		/** Files the zone took out of its list itself: the file input tells its own changes. */
		removed: (names: readonly string[]) => {
			if (names.length === 0) return;
			removed.push(...names);
			later();
		},
		stop: () => clearTimeout(timer),
	};
}

/** A change of the file input's files, as it reports one. */
export type FileChange = {
	reason: string;
	added: readonly File[];
	removed: readonly File[];
	rejected: readonly unknown[];
};

/**
 * What the file input tells as it takes, turns down or lets go of files, from the zone's `labels`, so one set of labels
 * translates everything screen readers hear. Like ui-sdk's own message: a replacement tells what came in.
 */
export function describeFileChange(change: FileChange, labels: UploadZoneLabels): string | null {
	if (change.reason === "reset") return null;
	const messages = [
		change.added.length > 0 ? labels.accepted(change.added.length) : "",
		change.rejected.length > 0 ? labels.rejected(change.rejected.length) : "",
		change.removed.length > 0 && change.added.length === 0
			? labels.removed(change.removed.map((file) => file.name))
			: "",
	].filter(Boolean);
	return messages.length > 0 ? messages.join(" ") : null;
}
