import { type RefObject, useLayoutEffect, useState } from "react";
import type { ImageCropperCropCommitDetails, ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";
import { type LayoutStep, splitLayout } from "./crop-layout";

type Instance = ReturnType<typeof imageCropper>;
type Crop = NonNullable<ReturnType<Instance["get"]>["crop"]>;
type Entry = { next: Crop; details: ImageCropperCropCommitDetails; previous?: Crop | null; source?: string };
export function sameCrop(a: Crop, b: Crop | null | undefined) {
	return (
		b &&
		a.x === b.x &&
		a.y === b.y &&
		a.width === b.width &&
		a.height === b.height &&
		a.rotation === b.rotation &&
		a.flipX === b.flipX &&
		a.flipY === b.flipY
	);
}

// React can deliver several commands in one render. A layout effect may
// enqueue another command before we have drained this render's entries.
export function useControlledCommits(
	instance: Instance,
	writing: RefObject<LayoutStep | null>,
	crop: ImageCropperOptions["crop"],
	notify: ImageCropperOptions["onCropCommit"],
) {
	const [queued, setEntries] = useState<Entry[]>([]);
	useLayoutEffect(() => {
		const last = queued.at(-1);
		if (!last || writing.current?.from === last.next) return;
		setEntries((all) => all.filter((entry) => !queued.includes(entry)));
		const { src, crop: accepted } = instance.get();
		if (!accepted || src !== last.source || !crop || !notify) return;
		const { batch: entries, commit } = splitLayout(
			writing.current,
			queued.filter((entry) => entry.source === src),
			(entry) => entry,
			notify,
			sameCrop,
		);
		if (!entries.length) return;
		if (sameCrop(accepted, last.previous) && crop !== last.next) return;
		const matched = entries.reduce((index, entry, i) => (sameCrop(entry.next, accepted) ? i : index), -1);
		const end = matched < 0 ? entries.length - 1 : matched;
		for (const entry of entries.slice(0, end)) {
			if (entry.source === src) commit(entry.next, entry.details);
		}
		commit(accepted, entries[end]!.details);
	}, [instance, writing, crop, notify, queued]);
	return (entry: Entry) => setEntries((all) => [...all, entry]);
}
