import { startTransition, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
	ImageCrop,
	ImageCropperCropChangeDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";

type Instance = ReturnType<typeof imageCropper>;
type Commit = NonNullable<ImageCropperOptions["onCropCommit"]>;
type InterruptedDrag = {
	controlled: boolean;
	finish: (event: PointerEvent, commit: Commit) => void;
};
type Release = {
	instance: Instance;
	event: PointerEvent;
	gesture: InterruptedDrag;
	moves: Map<string, PointerEvent>;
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
// the final move. Retain it until the commit for this gesture.
function trackMoves(
	instance: Instance,
	{ lastMoves, pointer, afterKey }: Pick<ReturnType<typeof useCropGesture>, "lastMoves" | "pointer" | "afterKey">,
	finish: (release: Release) => void,
) {
	const doc = instance.part("root").el?.ownerDocument;
	const moves = new Map<string, PointerEvent>();
	lastMoves.current = moves;
	let release: PointerEvent | undefined;
	function handleRelease(event: PointerEvent) {
		if (pointer.current.get(event.pointerType)?.pointerId === event.pointerId) release = event;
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
			finish({ instance, event: release, gesture: interrupted, moves });
			return;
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
	const [pending, setPending] = useState<Release>();
	useLayoutEffect(() => {
		latest.current = onCommit;
		if (!pending) return;
		setPending(undefined);
		if (pending.instance !== instance || pending.moves !== lastMoves.current || instance.get().dragging) return;
		pending.gesture.finish(pending.event, onCommit);
		pending.moves.clear();
	}, [instance, lastMoves, onCommit, pending]);
	const feature = useMemo(() => pressFeature(instance, pointer), [instance, pointer]);
	useLayoutEffect(() => {
		instance.use(feature);
		function finishRelease(release: Release) {
			if (release.gesture.controlled) {
				// Let React apply the owner's pending crop updates first. The SDK
				// receives those props in usePrimitive's earlier layout effect.
				startTransition(() => setPending(release));
				return;
			}
			release.gesture.finish(release.event, latest.current);
			release.moves.clear();
		}
		let active = false;
		let stop: (() => void) | undefined;
		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			if (dragging && !active) {
				dragStart.current = crop;
				if (dragging !== "pan") stop = trackMoves(instance, { pointer, lastMoves, afterKey }, finishRelease);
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
