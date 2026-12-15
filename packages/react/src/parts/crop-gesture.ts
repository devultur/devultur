import { useLayoutEffect, useMemo, useRef } from "react";
import type {
	ImageCrop,
	ImageCropperCropChangeDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";

type Instance = ReturnType<typeof imageCropper>;
type Commit = NonNullable<ImageCropperOptions["onCropCommit"]>;
type InterruptedDrag = {
	preview?: Required<ImageCrop>;
	finish: (event: PointerEvent, commit: Commit, preview?: Required<ImageCrop>) => void;
};
export type PointerStart = Pick<PointerEvent, "pointerId" | "clientX" | "clientY"> & {
	crop: Required<ImageCrop> | null;
	edge: ReturnType<Instance["get"]>["dragging"];
};

// The SDK rounds before notifying us. An edge can shift by one pixel while
// the rounded size stays unchanged. Identify the interaction by its handle.
export function isHandleResize(details: ImageCropperCropChangeDetails, dragging: PointerStart["edge"]) {
	if (details.reason === "drag") return dragging !== null && dragging !== "move" && dragging !== "pan";
	if (details.reason !== "step-key") return false;
	const target = details.event?.target as Element | null;
	return !!target?.closest?.('[data-slot="image-cropper-handle"]');
}

export function useCropGesture() {
	const dragStart = useRef<Required<ImageCrop> | null>(null);
	const pointer = useRef(new Map<string, PointerStart>());
	const lastMoves = useRef(new Map<string, PointerEvent>());
	const afterKey = useRef<InterruptedDrag | null>(null);
	return { dragStart, pointer, lastMoves, afterKey };
}

// The SDK reads its origin as the part starts the gesture. The application’s part handler
// has already run, and a bubbling ancestor can still edit the selection later.
// Capture at that boundary for both direct SDK parts and Devultur parts.
function pressFeature(
	instance: Instance,
	pointer: ReturnType<typeof useCropGesture>["pointer"],
): Parameters<Instance["use"]>[0] {
	function capture(event: PointerEvent, edge: PointerStart["edge"] = null) {
		const { pointerId, pointerType, isPrimary, clientX, clientY } = event;
		if (event.button !== 0 || event.defaultPrevented) return;
		if (!isPrimary && pointerType !== "mouse" && pointerType !== "") return;
		pointer.current.set(pointerType, { pointerId, clientX, clientY, edge, crop: instance.get().crop });
	}
	return {
		slots: {},
		extend({ internal }) {
			const { selectionPointerdown, viewportPointerdown } = internal;
			internal.selectionPointerdown = (event, element, handle) => {
				// A nested handle's press also reaches the surrounding selection.
				const target = event.target as Element | null;
				const fromHandle = handle === "move" && target?.closest?.('[data-slot="image-cropper-handle"]');
				if (!fromHandle && instance.get().mode === "box") capture(event, handle);
				selectionPointerdown(event, element, handle);
			};
			internal.viewportPointerdown = (event, element) => {
				if (instance.get().mode === "frame") capture(event);
				viewportPointerdown(event, element);
			};
		},
	};
}

// Several pointer positions can clamp to one rectangle, so the SDK may skip
// the final move. Retain it until the synchronous commit for this gesture.
function trackMoves(
	instance: Instance,
	{ lastMoves, pointer, afterKey }: Pick<ReturnType<typeof useCropGesture>, "lastMoves" | "pointer" | "afterKey">,
	commit: Commit,
) {
	const doc = instance.part("root").el?.ownerDocument;
	const moves = new Map<string, PointerEvent>();
	lastMoves.current = moves;
	let release: PointerEvent | undefined;
	let previewAtRelease: InterruptedDrag["preview"];
	let renderedAtRelease: Required<ImageCrop> | null = null;
	function handleRelease(event: PointerEvent) {
		if (pointer.current.get(event.pointerType)?.pointerId !== event.pointerId) return;
		release = event;
		previewAtRelease = afterKey.current?.preview;
		renderedAtRelease = instance.get().crop;
	}
	function track(event: PointerEvent) {
		if (pointer.current.get(event.pointerType)?.pointerId === event.pointerId) moves.set(event.pointerType, event);
	}
	doc?.addEventListener("pointermove", track, true);
	doc?.addEventListener("pointerup", handleRelease, true);
	return () => {
		doc?.removeEventListener("pointermove", track, true);
		doc?.removeEventListener("pointerup", handleRelease, true);
		const interrupted = afterKey.current;
		afterKey.current = null;
		if (release && interrupted && !instance.get().dragging) {
			// React may render a replacement during pointerup. Prefer the live crop
			// unless the SDK flushed a new proposal that still awaits its render.
			const rendered = instance.get().crop;
			const flushed = interrupted.preview !== previewAtRelease;
			const updated = previewAtRelease || rendered !== renderedAtRelease;
			const finalCrop = !flushed && updated ? rendered : interrupted.preview;
			interrupted.finish(release, commit, finalCrop ?? undefined);
		}
		queueMicrotask(() => moves.clear());
	};
}

export function useDragTracking(
	instance: Instance,
	{ dragStart, pointer, lastMoves, afterKey }: ReturnType<typeof useCropGesture>,
	onCommit: Commit,
) {
	const latest = useRef(onCommit);
	useLayoutEffect(() => {
		latest.current = onCommit;
	});
	const feature = useMemo(() => pressFeature(instance, pointer), [instance, pointer]);
	useLayoutEffect(() => {
		instance.use(feature);
		let active = false;
		let stop: (() => void) | undefined;
		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			if (dragging && !active) {
				dragStart.current = crop;
				if (dragging !== "pan")
					stop = trackMoves(instance, { pointer, lastMoves, afterKey }, (crop, details) =>
						latest.current(crop, details),
					);
			}
			const ended = !dragging && active;
			active = dragging !== null;
			if (ended) {
				const finish = stop;
				stop = undefined;
				finish?.();
			}
		});
		return () => {
			stop?.();
			unsubscribe();
			lastMoves.current.clear();
			// React detaches before the SDK rolls back an unfinished drag.
			// Keep the plain crop snapshots alive for that final callback.
		};
	}, [instance, feature, dragStart, pointer, lastMoves, afterKey]);
}
