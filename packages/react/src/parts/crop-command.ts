import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { sourceOf } from "@ui-sdk/core";
import type {
	ImageCropperCropChangeDetails,
	ImageCropperCropCommitDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";
import { type Crop, sameCrop } from "./crop-geometry";

export type CommandPhoto = { src: string | undefined };
type Reason = ImageCropperCropCommitDetails["reason"];
export type ProposedEdit = {
	previous: Crop | null;
	next: Crop;
	origin: Crop | null;
	reason: Reason;
	photo: CommandPhoto;
	event?: Event;
};
// The slider and wheel coalesce several changes. Keep their first accepted
// rectangle so a return to it will not trigger a redundant save.
export function proposedEdit(
	prior: ProposedEdit | null,
	previous: Crop | null,
	next: Crop,
	details: ImageCropperCropChangeDetails,
	photo: CommandPhoto,
): ProposedEdit {
	const { reason, event } = details;
	const series = reason === "wheel" || reason === "zoom-input";
	const origin = series && prior?.reason === reason && prior.photo === photo ? prior.origin : previous;
	return { next, previous, origin, reason, photo, event };
}

// Keyboard and button actions run in an event. A controller command
// can also originate in an effect, where React cannot flush synchronously.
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
export function useCommandTracking(instance: Instance, proposal: RefObject<ProposedEdit | null>, commit: Commit) {
	const latest = useRef(commit);
	const issuing = useRef(false);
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
			if (!crop || pending.photo.src !== src || sameCrop(crop, pending.origin)) return;
			if (reason === "wheel") latest.current(crop, { reason, event: event as WheelEvent, source: sourceOf(event) });
			else latest.current(crop, { reason, event, source: sourceOf(event) });
		}
		return {
			slots: {},
			extend(api) {
				// Public commands may carry any event and reason. Track their synchronous
				// scope, including nested commands, rather than classifying by the label.
				function track<Args extends unknown[]>(write: (...args: Args) => boolean) {
					return (...args: Args) => {
						const previous = issuing.current;
						issuing.current = true;
						try {
							return write(...args);
						} finally {
							issuing.current = previous;
						}
					};
				}
				api.setCrop = track(api.setCrop);
				api.setZoom = track(api.setZoom);
				api.rotate = track(api.rotate);
				api.flip = track(api.flip);
				const { internal } = api;
				const { zoomInput, zoomCommit, wheel, viewportPointerdown, selectionPointerdown } = internal;
				function beforePress(event: PointerEvent) {
					if (instance.get().dragging || event.defaultPrevented || event.button !== 0) return;
					const pending = proposal.current;
					if (pending?.reason === "wheel" || pending?.reason === "zoom-input")
						finish(pending.reason, pending.event ?? event);
				}
				internal.viewportPointerdown = (event, element) => {
					if (instance.get().mode === "frame") beforePress(event);
					viewportPointerdown(event, element);
				};
				internal.selectionPointerdown = (event, element, edge) => {
					if (instance.get().mode === "box") beforePress(event);
					selectionPointerdown(event, element, edge);
				};
				internal.zoomInput = (event, element) => {
					const pending = proposal.current;
					if (pending?.reason === "wheel") finish("wheel", pending.event ?? event);
					zoomInput(event, element);
				};
				internal.zoomCommit = (event) => {
					zoomCommit(event);
					finish("zoom-input", event);
				};
				internal.wheel = (event, element) => {
					const pending = proposal.current;
					if (pending?.reason === "zoom-input") finish("zoom-input", pending.event ?? event);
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
		// beta.25 has one shared commit slot for pointer and zoom. A source
		// transition invalidates the old series even if its URL later returns.
		let previous = instance.get();
		const unsubscribe = instance.subscribe(() => {
			const current = instance.get();
			const ended = previous.dragging && !current.dragging;
			if (previous.src !== current.src || ended) {
				clearTimeout(timer.current);
				const reason = proposal.current?.reason;
				if (reason === "wheel" || reason === "zoom-input") proposal.current = null;
			}
			previous = current;
		});
		return () => {
			unsubscribe();
			clearTimeout(timer.current);
		};
	}, [instance, feature, proposal]);
	return issuing;
}

// Effects cannot use flushSync. Reconcile their controller command with
// the next committed owner render and reject stale or unchanged proposals.
export function useControllerCompletion(
	instance: Instance,
	proposal: RefObject<ProposedEdit | null>,
	commit: Commit,
	photo: CommandPhoto,
) {
	const [pending, setPending] = useState<{ edit: ProposedEdit; details: ImageCropperCropCommitDetails }>();
	useLayoutEffect(() => {
		if (!pending) return;
		setPending(undefined);
		const { edit, details } = pending;
		const { src, crop } = instance.get();
		if (proposal.current !== edit) return;
		proposal.current = null;
		if (edit.photo !== photo || src !== photo.src || !crop || sameCrop(crop, edit.previous)) return;
		commit(crop, details);
	}, [pending, instance, proposal, commit, photo]);
	return setPending;
}
