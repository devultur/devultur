import type { ImageCropperCropCommitDetails } from "@ui-sdk/core/image-cropper";
import { type Crop, sameDimensions, sameTransform } from "./crop-geometry";

type Reason = ImageCropperCropCommitDetails["reason"];
export type ProposedEdit = { previous: Crop | null; next: Crop; origin: Crop | null; reason: Reason };
// The slider and wheel coalesce several changes. Keep their first accepted
// rectangle so a return to it will not trigger a redundant save.
export function proposedEdit(
	prior: ProposedEdit | null,
	previous: Crop | null,
	next: Crop,
	reason: Reason,
): ProposedEdit {
	const series = reason === "wheel" || reason === "zoom-input";
	const origin = series && prior?.reason === reason ? prior.origin : previous;
	return { next, previous, origin, reason };
}
// A button or controller transform can commit before React has applied the
// owner's adjustment. Resolve that adjustment before recording the command.
export function isTransform(reason: Reason, previous: Crop | null | undefined, next: Crop) {
	if (reason === "rotate-press" || reason === "flip-press") return true;
	return reason === "imperative" && !!previous && (!sameDimensions(previous, next) || !sameTransform(previous, next));
}
