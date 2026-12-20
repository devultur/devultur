import { type RefObject, useLayoutEffect, useState } from "react";
import type { ImageCropperCropCommitDetails, ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";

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
	writing: RefObject<{ from?: Crop } | null>,
	crop: ImageCropperOptions["crop"],
	commit: ImageCropperOptions["onCropCommit"],
) {
	const [entries, setEntries] = useState<Entry[]>([]);
	useLayoutEffect(() => {
		const last = entries.at(-1);
		if (!last || writing.current?.from === last.next) return;
		setEntries((all) => all.filter((entry) => !entries.includes(entry)));
		const { src, crop: accepted } = instance.get();
		if (!accepted || src !== last.source || !crop || !commit) return;
		if (sameCrop(accepted, last.previous) && crop !== last.next) return;
		const matched = entries.reduce((index, entry, i) => (sameCrop(entry.next, accepted) ? i : index), -1);
		const end = matched < 0 ? entries.length - 1 : matched;
		for (const entry of entries.slice(0, end)) {
			if (entry.source === src) commit(entry.next, entry.details);
		}
		commit(accepted, entries[end]!.details);
	}, [instance, writing, crop, commit, entries]);
	return (entry: Entry) => setEntries((all) => [...all, entry]);
}
