import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
	ImageCrop,
	ImageCropperCropChangeDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";
import { cropFrame, observeRelease, releaseFrame } from "./crop-frame";

type Instance = ReturnType<typeof imageCropper>;
type Commit = NonNullable<ImageCropperOptions["onCropCommit"]>;
type InterruptedDrag = {
	controlled: boolean;
	finish: (event: PointerEvent, commit: Commit, selection?: Required<ImageCrop> | null) => void;
};
type Release = {
	event: PointerEvent;
	gesture: InterruptedDrag;
	selection?: Required<ImageCrop> | null;
	resume?: () => void;
	observer?: ReturnType<typeof observeRelease>;
	moves: Map<string, PointerEvent>;
};
export type PointerStart = Pick<PointerEvent, "pointerId" | "clientX" | "clientY"> & {
	crop: Required<ImageCrop> | null;
	edge: ReturnType<Instance["get"]>["dragging"];
	cancelled?: boolean;
	frame?: ReturnType<typeof cropFrame>;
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
	watch: { readonly current: ((doc: Document) => void) | null },
	afterKey: ReturnType<typeof useCropGesture>["afterKey"],
	isControlled: { readonly current: boolean },
): Parameters<Instance["use"]>[0] {
	function capture(event: PointerEvent, edge: PointerStart["edge"] = null) {
		const { pointerId, pointerType, isPrimary, clientX, clientY } = event;
		if (event.button !== 0 || event.defaultPrevented) return;
		if (!isPrimary && pointerType !== "mouse" && pointerType !== "") return;
		watch.current?.((event.target as Element).ownerDocument);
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
				const start = pointer.current.get(event.pointerType);
				if (!isControlled.current || !start || start.pointerId !== event.pointerId || fromHandle)
					return selectionPointerdown(event, element, handle);
				const frame = cropFrame(element, () => !!afterKey.current?.controlled);
				start.frame = frame;
				selectionPointerdown(event, frame?.element ?? element, handle);
			};
			internal.viewportPointerdown = (event, element) => {
				if (instance.get().mode === "frame") capture(event);
				viewportPointerdown(event, element);
			};
		},
	};
}

function cancelDrag(starts: Map<string, PointerStart>) {
	for (const contact of starts.values()) contact.cancelled = true;
}

// Several pointer positions can clamp to one rectangle, so the SDK may skip
// the final move. Retain it until the commit for this gesture.
function trackMoves(
	instance: Instance,
	{ lastMoves, pointer, afterKey }: Pick<ReturnType<typeof useCropGesture>, "lastMoves" | "pointer" | "afterKey">,
	owner: PointerStart | undefined,
	finish: (release: Release) => void,
) {
	const doc = instance.part("root").el?.ownerDocument;
	const moves = new Map<string, PointerEvent>();
	lastMoves.current = moves;
	let release: PointerEvent | undefined;
	let resume: (() => void) | undefined;
	function owns(event: PointerEvent) {
		return owner?.pointerId === event.pointerId && owner === pointer.current.get(event.pointerType);
	}
	function handleRelease(event: PointerEvent) {
		if (!owns(event)) return;
		release = event;
		if (!afterKey.current?.controlled || !owner?.frame) return;
		const frame = owner.frame;
		resume = releaseFrame(instance, instance.part("root").el, event, frame);
		// Finish before the next input even when a React handler stops bubbling.
		// The owner can still replace the controlled selection during dispatch.
		if (owner.frame === frame) frame.finish(event);
	}
	function handleCancel(event: PointerEvent) {
		if (owner && owns(event)) owner.cancelled = true;
	}
	function handleEscape(event: KeyboardEvent) {
		if (event.key === "Escape") cancelDrag(pointer.current);
	}
	function track(event: PointerEvent) {
		if (owns(event)) moves.set(event.pointerType, event);
	}
	doc?.addEventListener("pointermove", track, true);
	doc?.addEventListener("pointerup", handleRelease, true);
	doc?.addEventListener("pointercancel", handleCancel, true);
	doc?.addEventListener("keydown", handleEscape, true);
	function stop() {
		doc?.removeEventListener("pointermove", track, true);
		doc?.removeEventListener("pointerup", handleRelease, true);
		doc?.removeEventListener("pointercancel", handleCancel, true);
		doc?.removeEventListener("keydown", handleEscape, true);
		if (owner) owner.frame = undefined;
		const interrupted = afterKey.current;
		afterKey.current = null;
		if (release && interrupted) {
			finish({ event: release, gesture: interrupted, moves, resume });
			return;
		}
		queueMicrotask(() => moves.clear());
	}
	return { stop };
}

export function useDragTracking(
	instance: Instance,
	{ dragStart, pointer, lastMoves, afterKey }: ReturnType<typeof useCropGesture>,
	onCommit: Commit,
	controlled: boolean,
) {
	const latest = useRef(onCommit);
	const isControlled = useRef(controlled);
	const [pending, setPending] = useState<PointerEvent>();
	const waiting = useRef<Release | null>(null);
	// A release may close the editor or be followed immediately by another
	// press. Consume it exactly once, before either can replace the gesture.
	const flush = useCallback(() => {
		const release = waiting.current;
		if (!release) return;
		waiting.current = null;
		setPending(undefined);
		if (release.observer?.isPending) release.observer.detach();
		release.resume?.();
		release.gesture.finish(release.event, latest.current, release.selection);
		release.moves.clear();
	}, []);
	useLayoutEffect(() => {
		latest.current = onCommit;
		isControlled.current = controlled;
		const release = waiting.current;
		if (!release || release.event !== pending) return;
		// A native release can flush React between listeners. Keep the target
		// mounted until the owner has had its chance to handle that event.
		if (pending.eventPhase) {
			release.selection = instance.get().crop;
			const deferred = setTimeout(flush, 0);
			return () => clearTimeout(deferred);
		}
		// stopImmediatePropagation skips the trailing listener on the same node.
		// Only in that case is this render our first chance to read the owner's edit.
		if (release.observer?.needsSnapshot) release.selection = instance.get().crop;
		flush();
	}, [controlled, flush, instance, onCommit, pending]);
	const watch = useRef<((doc: Document) => void) | null>(null);
	const feature = useMemo(
		() => pressFeature(instance, pointer, watch, afterKey, isControlled),
		[instance, pointer, afterKey],
	);
	useLayoutEffect(() => {
		instance.use(feature);
		let mounted = true;
		function finishRelease(release: Release) {
			if (release.gesture.controlled) {
				// Only props received during pointerup belong to the release. A later
				// parent edit can render in the same batch as the pending notification.
				release.selection = instance.get().crop;
				waiting.current = release;
				if (!mounted) return;
				setPending(release.event);
				release.observer = observeRelease(
					release.event,
					() => {
						if (waiting.current !== release) return;
						// Drain the handlers' controlled edits before a later action can join
						// their batch. The layout effect records the crop during dispatch.
						flushSync(() => {});
						if (release.event.cancelBubble) flush();
					},
					finishBeforePress,
				);
				return;
			}
			release.gesture.finish(release.event, latest.current, release.selection);
			release.moves.clear();
		}
		let active = false;
		let tracking: ReturnType<typeof trackMoves> | undefined;
		// Window listeners can fire in registration order even at the target.
		// Register before the SDK starts listening on pointer-down.
		let doc: Document | undefined;
		// The SDK starts a box drag synchronously when one pointer crosses
		// the threshold. Another device can have a primary press of its own.
		let moving: PointerStart | undefined;
		// React capture handlers for the next press can already edit the crop.
		// Settle the previous release before any of those handlers run.
		function finishBeforePress() {
			const release = waiting.current;
			if (!release) return;
			flushSync(() => setPending(release.event));
			flush();
		}
		function handleMove(event: PointerEvent) {
			if (active) return;
			const start = pointer.current.get(event.pointerType);
			moving = start?.pointerId === event.pointerId ? start : undefined;
		}
		function handleBlur(event: FocusEvent) {
			if (active && event.eventPhase === event.AT_TARGET) cancelDrag(pointer.current);
		}
		function detach() {
			doc?.removeEventListener("pointerdown", finishBeforePress, true);
			doc?.removeEventListener("pointermove", handleMove, true);
			doc?.defaultView?.removeEventListener("blur", handleBlur, true);
		}
		// A custom root can mount later or move to a different document.
		watch.current = (next) => {
			if (doc === next) return;
			detach();
			doc = next;
			doc.addEventListener("pointerdown", finishBeforePress, true);
			doc.addEventListener("pointermove", handleMove, true);
			doc.defaultView?.addEventListener("blur", handleBlur, true);
		};
		const initial = instance.part("root").el?.ownerDocument;
		if (initial) watch.current(initial);

		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			if (dragging && !active) {
				dragStart.current = crop;
				if (dragging !== "pan")
					tracking = trackMoves(instance, { pointer, lastMoves, afterKey }, moving, finishRelease);
			}
			const ended = !dragging && active;
			active = dragging !== null;
			if (ended) {
				const endedGesture = tracking;
				tracking = undefined;
				endedGesture?.stop();
			}
		});
		return () => {
			mounted = false;
			watch.current = null;
			detach();
			unsubscribe();
			tracking?.stop();
			flush();
			lastMoves.current.clear();
			// React detaches before the SDK rolls back an unfinished drag.
			// Keep the plain crop snapshots alive for that final callback.
		};
	}, [instance, feature, dragStart, pointer, lastMoves, afterKey, flush]);
	return () => {
		const release = waiting.current;
		if (release && !release.event.eventPhase) flush();
	};
}
