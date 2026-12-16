import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
	ImageCrop,
	ImageCropperCropChangeDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";
import { cropFrame } from "./crop-frame";

type Instance = ReturnType<typeof imageCropper>;
type Crop = Required<ImageCrop>;
type Commit = NonNullable<ImageCropperOptions["onCropCommit"]>;
type InterruptedDrag = {
	controlled: boolean;
	proposal?: { before: Crop | null; next: Crop };
	finish: (event: PointerEvent, commit: Commit, proposal?: Crop) => void;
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
	cancelled?: boolean;
	flushFrame?: () => void;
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
	flush: (doc: Document) => void,
	mayClose: { readonly current: boolean },
): Parameters<Instance["use"]>[0] {
	function capture(event: PointerEvent, edge: PointerStart["edge"] = null) {
		const { pointerId, pointerType, isPrimary, clientX, clientY } = event;
		if (event.button !== 0 || event.defaultPrevented) return;
		if (!isPrimary && pointerType !== "mouse" && pointerType !== "") return;
		flush((event.target as Element).ownerDocument);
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
				if (!mayClose.current || !start || start.pointerId !== event.pointerId || fromHandle)
					return selectionPointerdown(event, element, handle);
				const frame = cropFrame(element);
				start.flushFrame = frame?.flush;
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
	function owns(event: PointerEvent) {
		return owner?.pointerId === event.pointerId && owner === pointer.current.get(event.pointerType);
	}
	function handleRelease(event: PointerEvent) {
		if (!owns(event)) return;
		release = event;
		if (afterKey.current?.controlled) owner?.flushFrame?.();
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
	return () => {
		doc?.removeEventListener("pointermove", track, true);
		doc?.removeEventListener("pointerup", handleRelease, true);
		doc?.removeEventListener("pointercancel", handleCancel, true);
		doc?.removeEventListener("keydown", handleEscape, true);
		if (owner) owner.flushFrame = undefined;
		const interrupted = afterKey.current;
		afterKey.current = null;
		if (release && interrupted) {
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
	canCloseOnRelease: boolean,
) {
	const latest = useRef(onCommit);
	const mayClose = useRef(canCloseOnRelease);
	const [pending, setPending] = useState<Release>();
	const waiting = useRef<Release | null>(null);
	// A release may close the editor or be followed immediately by another
	// press. Consume it exactly once, before either can replace the gesture.
	const flush = useCallback((rendered = false) => {
		const release = waiting.current;
		if (!release) return;
		waiting.current = null;
		// If the editor vanishes before layout,
		// the final accepted move can still be waiting for its React render.
		const proposal = release.gesture.proposal;
		const pendingCrop = !rendered && proposal?.before === release.instance.get().crop ? proposal.next : undefined;
		release.gesture.finish(release.event, latest.current, pendingCrop);
		release.moves.clear();
	}, []);
	useLayoutEffect(() => {
		latest.current = onCommit;
		mayClose.current = canCloseOnRelease;
		if (!pending) return;
		setPending(undefined);
		if (waiting.current === pending) flush(true);
	}, [canCloseOnRelease, flush, onCommit, pending]);
	const watch = useRef<((doc: Document) => void) | null>(null);
	const finishBeforePress = useCallback(
		(doc: Document) => {
			watch.current?.(doc);
			const release = waiting.current;
			if (!release) return;
			// Another press in the same batch must start from the owner's
			// rendered selection, including a replacement of the last proposal.
			flushSync(() => setPending(release));
			flush(true);
		},
		[flush],
	);
	const feature = useMemo(
		() => pressFeature(instance, pointer, finishBeforePress, mayClose),
		[instance, pointer, finishBeforePress],
	);
	useLayoutEffect(() => {
		instance.use(feature);
		let mounted = true;
		function finishRelease(release: Release) {
			if (release.gesture.controlled) {
				waiting.current = release;
				if (!mounted) return;
				// Reconcile in layout after the SDK receives the controlled props.
				// Joining an async transition could defer this past another edit.
				setPending(release);
				return;
			}
			release.gesture.finish(release.event, latest.current);
			release.moves.clear();
		}
		let active = false;
		// Window listeners can fire in registration order even at the target.
		// Register before the SDK starts listening on pointer-down.
		let doc: Document | undefined;
		// The SDK starts a box drag synchronously when one pointer crosses
		// the threshold. Another device can have a primary press of its own.
		let moving: PointerStart | undefined;
		function handleMove(event: PointerEvent) {
			if (active) return;
			const start = pointer.current.get(event.pointerType);
			moving = start?.pointerId === event.pointerId ? start : undefined;
		}
		function handleBlur(event: FocusEvent) {
			if (active && event.eventPhase === event.AT_TARGET) cancelDrag(pointer.current);
		}
		function detach() {
			doc?.removeEventListener("pointermove", handleMove, true);
			doc?.defaultView?.removeEventListener("blur", handleBlur, true);
		}
		// A custom root can mount later or move to a different document.
		watch.current = (next) => {
			if (doc === next) return;
			detach();
			doc = next;
			doc.addEventListener("pointermove", handleMove, true);
			doc.defaultView?.addEventListener("blur", handleBlur, true);
		};
		const initial = instance.part("root").el?.ownerDocument;
		if (initial) watch.current(initial);
		let stop: (() => void) | undefined;
		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			const interrupted = afterKey.current;
			if (interrupted?.proposal && interrupted.proposal.before !== crop) interrupted.proposal = undefined;
			if (dragging && !active) {
				dragStart.current = crop;
				if (dragging !== "pan") stop = trackMoves(instance, { pointer, lastMoves, afterKey }, moving, finishRelease);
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
			mounted = false;
			watch.current = null;
			detach();
			stop?.();
			unsubscribe();
			flush();
			lastMoves.current.clear();
			// React detaches before the SDK rolls back an unfinished drag.
			// Keep the plain crop snapshots alive for that final callback.
		};
	}, [instance, feature, dragStart, pointer, lastMoves, afterKey, flush]);
}
