import { useLayoutEffect, useMemo, useRef } from "react";
import type { ImageCrop, imageCropper } from "@ui-sdk/core/image-cropper";

type Instance = ReturnType<typeof imageCropper>;
export type PointerStart = Pick<PointerEvent, "pointerId" | "clientX" | "clientY"> & {
	crop: Required<ImageCrop> | null;
	edge: ReturnType<Instance["get"]>["dragging"];
};

export function useCropGesture() {
	const dragStart = useRef<Required<ImageCrop> | null>(null);
	const pointer = useRef(new Map<string, PointerStart>());
	const lastMoves = useRef(new Map<string, PointerEvent>());
	return { dragStart, pointer, lastMoves };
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
	{ dragStart, pointer, lastMoves }: ReturnType<typeof useCropGesture>,
) {
	const feature = useMemo(() => pressFeature(instance, pointer), [instance, pointer]);
	useLayoutEffect(() => {
		instance.use(feature);
		let active = false;
		let stop: (() => void) | undefined;
		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			if (dragging && !active) {
				dragStart.current = crop;
				if (dragging !== "pan") stop = trackMoves(instance, { pointer, lastMoves });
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
	}, [instance, feature, dragStart, pointer, lastMoves]);
}
