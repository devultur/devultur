// Where focus goes when what had it leaves: a canceled upload's Cancel becomes its Retry (and back), and a removed
// line hands focus to the line that took its place, else the one before it, else the file picker's button.
import { createFocusRecovery, type PrimitiveContext } from "@ui-sdk/core";
import type { UploadZoneOptions, UploadZoneState } from "./state";

type Context = PrimitiveContext<UploadZoneOptions, UploadZoneState, string>;

const firstButton = (line: HTMLElement | undefined) =>
	line?.querySelector<HTMLElement>("button:not([disabled])") ?? undefined;

export function createLineFocus(context: Context) {
	// Where each line that left was, to find the one that took its place.
	const leftAt = new Map<string, number>();

	const neighborOf = (id: string) => {
		const index = leftAt.get(id) ?? 0;
		leftAt.delete(id);
		const { uploads } = context.store.get();
		const next = uploads[index] ?? uploads[index - 1];
		if (next) return firstButton(context.element("item", next.id));
		return context.element("root")?.querySelector<HTMLElement>('[data-slot="file-input-trigger"]') ?? undefined;
	};

	const lines = createFocusRecovery({ fallback: (lost) => neighborOf(lost.key) });
	const buttons = createFocusRecovery({
		fallback: (lost) => {
			// The button left with its line: focus moves on as for the line.
			if (!context.store.get().uploads.some((upload) => upload.id === lost.key)) return neighborOf(lost.key);
			return (
				context.element("item-retry", lost.key) ??
				context.element("item-cancel", lost.key) ??
				context.element("item-remove", lost.key)
			);
		},
	});

	return {
		lines,
		buttons,
		/** Lines about to leave the list, by id. */
		leaving: (ids: readonly string[]) => {
			const { uploads } = context.store.get();
			for (const id of ids)
				leftAt.set(
					id,
					uploads.findIndex((upload) => upload.id === id),
				);
		},
	};
}
