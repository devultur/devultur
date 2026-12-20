import type { ImageCropperCropCommitDetails, imageCropper } from "@ui-sdk/core/image-cropper";

type Crop = NonNullable<ReturnType<ReturnType<typeof imageCropper>["get"]>["crop"]>;
type Commit = (crop: Crop, details: ImageCropperCropCommitDetails) => void;
export type LayoutStep = {
	from?: Crop;
	previous?: Crop | null;
	rendered?: Crop;
	matched?: boolean;
	confirmed?: boolean;
	followups?: Array<() => void>;
};

// A layout command can finish while the owner's correction is still inside
// onCropChange. Split the queue at that render before judging the later commands.
export function splitLayout<Entry>(
	step: LayoutStep | null,
	queued: Entry[],
	read: (entry: Entry) => { next: Crop; details: ImageCropperCropCommitDetails },
	notify: Commit,
	same: (a: Crop, b: Crop | null) => boolean | null | undefined,
) {
	const rendered = step?.rendered;
	if (!step || !rendered) return { batch: queued, commit: notify };
	const boundary = queued.findIndex((entry) => read(entry).next === step.from) + 1;
	const before = queued.slice(0, boundary).map(read);
	const match = step.confirmed
		? -1
		: before.reduce((last, entry, index) => (same(entry.next, rendered) ? index : last), -1);
	step.matched = match >= 0;
	if (step.confirmed || !same(rendered, step.previous ?? null)) {
		const accepted = match < 0 ? before : before.slice(0, match + 1);
		for (const entry of accepted) notify(entry.next, entry.details);
	}
	const followups = step.followups ?? [];
	step.followups = followups;
	const commit: Commit = (crop, details) => {
		followups.push(() => notify(crop, details));
	};
	return { batch: queued.slice(boundary), commit };
}
