import { type RefObject, useLayoutEffect, useMemo, useRef } from "react";
import { sourceOf } from "@ui-sdk/core";
import type { ImageCropperCropCommitDetails, ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";
import { type Crop, sameCrop } from "./crop-geometry";

type Reason = ImageCropperCropCommitDetails["reason"];
export type ProposedEdit = {
	previous: Crop | null;
	next: Crop;
	origin: Crop | null;
	reason: Reason;
	src: string | undefined;
};
// The slider and wheel coalesce several changes. Keep their first accepted
// rectangle so a return to it will not trigger a redundant save.
export function proposedEdit(
	prior: ProposedEdit | null,
	previous: Crop | null,
	next: Crop,
	reason: Reason,
	src: string | undefined,
): ProposedEdit {
	const series = reason === "wheel" || reason === "zoom-input";
	const origin = series && prior?.reason === reason && prior.src === src ? prior.origin : previous;
	return { next, previous, origin, reason, src };
}

// Discrete edits commit in the SDK call itself. Flush the owner's update
// before accepting the proposed position, size or orientation.
export function isCommand(reason: Reason) {
	return (
		reason === "step-key" ||
		reason === "zoom-key" ||
		reason === "rotate-key" ||
		reason === "rotate-press" ||
		reason === "flip-press" ||
		reason === "imperative"
	);
}
type Instance = ReturnType<typeof imageCropper>;
type Commit = NonNullable<ImageCropperOptions["onCropCommit"]>;
// beta.25 omits commit when the raw final proposal equals the press.
// End the series even then, using the actual controlled selection.
export function useZoomCompletion(instance: Instance, proposal: RefObject<ProposedEdit | null>, commit: Commit) {
	const latest = useRef(commit);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useLayoutEffect(() => {
		latest.current = commit;
	}, [commit]);
	const feature = useMemo<Parameters<Instance["use"]>[0]>(() => {
		function finish(reason: "wheel" | "zoom-input", event: Event) {
			const pending = proposal.current;
			if (!pending || pending.reason !== reason) return;
			proposal.current = null;
			const { crop, src } = instance.get();
			if (!crop || pending.src !== src || sameCrop(crop, pending.origin)) return;
			if (reason === "wheel") latest.current(crop, { reason, event: event as WheelEvent, source: sourceOf(event) });
			else latest.current(crop, { reason, event, source: sourceOf(event) });
		}
		return {
			slots: {},
			extend({ internal }) {
				const { zoomCommit, wheel } = internal;
				internal.zoomCommit = (event) => {
					zoomCommit(event);
					finish("zoom-input", event);
				};
				internal.wheel = (event, element) => {
					wheel(event, element);
					clearTimeout(timer.current);
					// The SDK ends its wheel series after 300 ms of inactivity. Its timer
					// is registered first and consumes the proposal if it emits a commit.
					timer.current = setTimeout(() => finish("wheel", event), 300);
				};
			},
		};
	}, [instance, proposal]);
	useLayoutEffect(() => {
		instance.use(feature);
		return () => clearTimeout(timer.current);
	}, [instance, feature]);
}
