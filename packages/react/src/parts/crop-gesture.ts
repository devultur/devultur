import { useLayoutEffect, useRef } from "react";
import type { ImageCrop, imageCropper } from "@ui-sdk/core/image-cropper";

type Instance = ReturnType<typeof imageCropper>;
export type PointerStart = Pick<PointerEvent, "pointerId" | "clientX" | "clientY"> & {
	crop: Required<ImageCrop> | null;
};

export function useCropGesture() {
	const dragStart = useRef<Required<ImageCrop> | null>(null);
	const pointer = useRef(new Map<string, PointerStart>());
	const lastMoves = useRef(new Map<string, PointerEvent>());
	const pendingPress = useRef<WeakRef<PointerEvent> | null>(null);
	function captureStart(event: PointerEvent, instance: Instance, fallback: boolean) {
		// Match the SDK's press guards. Each pointer type can have a primary contact.
		const { pointerId, pointerType, isPrimary, clientX, clientY } = event;
		if (event.button !== 0 || event.defaultPrevented) return;
		if (!isPrimary && pointerType !== "mouse" && pointerType !== "") return;
		pendingPress.current = fallback ? new WeakRef(event) : null;
		pointer.current.set(pointerType, { pointerId, clientX, clientY, crop: instance.get().crop });
	}
	return { dragStart, pointer, lastMoves, pendingPress, captureStart };
}

// Several pointer positions can clamp to one rectangle, so the SDK may skip
// the final move. Retain it until the synchronous commit for this gesture.
function trackMoves(
	instance: Instance,
	{ lastMoves, pointer }: Pick<ReturnType<typeof useCropGesture>, "lastMoves" | "pointer">,
) {
	const doc = instance.part("root").el?.ownerDocument;
	const moves = new Map<string, PointerEvent>();
	lastMoves.current = moves;
	function track(event: PointerEvent) {
		if (pointer.current.get(event.pointerType)?.pointerId === event.pointerId) moves.set(event.pointerType, event);
	}
	doc?.addEventListener("pointermove", track, true);
	return () => {
		doc?.removeEventListener("pointermove", track, true);
		queueMicrotask(() => moves.clear());
	};
}

export function useDragTracking(
	instance: Instance,
	{ dragStart, pointer, lastMoves, pendingPress }: ReturnType<typeof useCropGesture>,
) {
	useLayoutEffect(() => {
		let active = false;
		let stop: (() => void) | undefined;
		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			// Direct SDK parts can change the crop during pointer-down without
			// bubbling to the root. A later keyboard edit is a separate event.
			const press = pendingPress.current?.deref();
			if (press?.eventPhase) {
				const start = pointer.current.get(press.pointerType);
				if (start?.pointerId === press.pointerId) start.crop = crop;
			} else pendingPress.current = null;
			if (dragging && !active) {
				dragStart.current = crop;
				if (dragging === "move") stop = trackMoves(instance, { pointer, lastMoves });
			}
			if (!dragging && active) {
				stop?.();
				stop = undefined;
			}
			active = dragging !== null;
		});
		return () => {
			stop?.();
			unsubscribe();
			lastMoves.current.clear();
			// React detaches before the SDK rolls back an unfinished drag.
			// Keep the plain crop snapshots alive for that final callback.
		};
	}, [instance, dragStart, pointer, lastMoves, pendingPress]);
}
