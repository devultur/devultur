// What screen readers hear as uploads end. ui-sdk's live region keeps only the last message of a burst, so uploads
// that end close together are told in one message: "3 files uploaded. photo.png failed to upload."
import { announce } from "@ui-sdk/core";
import type { UploadZoneLabels } from "./state";

/** How long it waits for other uploads to end before it speaks. */
export const ANNOUNCE_WINDOW_MS = 250;

export function createEndAnnouncer(labels: () => UploadZoneLabels) {
	let uploaded: string[] = [];
	let failed: string[] = [];
	let timer: ReturnType<typeof setTimeout> | undefined;

	const flush = () => {
		timer = undefined;
		const messages = [
			uploaded.length > 0 ? labels().uploaded(uploaded) : "",
			failed.length > 0 ? labels().uploadFailed(failed) : "",
		].filter(Boolean);
		const hasFailed = failed.length > 0;
		uploaded = [];
		failed = [];
		// A failure asks for attention: it interrupts.
		announce(messages.join(" "), { priority: hasFailed ? "assertive" : "polite" });
	};

	return {
		ended: (name: string, isDone: boolean) => {
			(isDone ? uploaded : failed).push(name);
			timer ??= setTimeout(flush, ANNOUNCE_WINDOW_MS);
		},
		stop: () => clearTimeout(timer),
	};
}
