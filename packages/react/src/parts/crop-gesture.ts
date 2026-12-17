import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { sourceOf } from "@ui-sdk/core";
import type {
	ImageCrop,
	ImageCropperCropChangeDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";
import { type cropFrame, observeRelease, releaseFrame } from "./crop-frame";
import { sameCrop, sameDimensions } from "./crop-geometry";
import { pressFeature, transferContact } from "./crop-press";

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
	rendered?: boolean;
	moves: Map<string, PointerEvent>;
};
export type PointerStart = Pick<PointerEvent, "clientX" | "clientY"> & {
	pointerId: number;
	crop: Required<ImageCrop> | null;
	edge: ReturnType<Instance["get"]>["dragging"];
	cancelled?: boolean;
	frame?: ReturnType<typeof cropFrame>;
	moved?: boolean;
	released?: PointerEvent;
	contacts?: Map<number, string>;
	scaled?: boolean;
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
	const committed = useRef<Required<ImageCrop> | null>(null);
	return { dragStart, pointer, lastMoves, afterKey, committed };
}

function cancelDrag(starts: Map<string, PointerStart>) {
	for (const contact of starts.values()) contact.cancelled = true;
}

// Several pointer positions can clamp to one rectangle, so the SDK may skip
// the final move. Retain it until the commit for this gesture.
function trackMoves(
	instance: Instance,
	{ lastMoves, pointer, afterKey, committed }: ReturnType<typeof useCropGesture>,
	owner: PointerStart | undefined,
	finish: (release: Release) => void,
	controlled: boolean,
) {
	const doc = instance.part("root").el?.ownerDocument;
	const { src, natural } = instance.get();
	const moves = new Map<string, PointerEvent>();
	lastMoves.current = moves;
	let release: PointerEvent | undefined;
	let resume: (() => void) | undefined;
	function owns(event: PointerEvent) {
		return owner?.pointerId === event.pointerId && owner === pointer.current.get(event.pointerType);
	}
	function handleRelease(event: PointerEvent) {
		if (transferContact(event, owner, pointer.current)) return;
		if (!owns(event)) return;
		release = event;
		if (!owner?.frame) return;

		if (!controlled) {
			owner.frame.finish(event);
			return;
		}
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
		if (release && owner) {
			// The SDK compares raw proposals and can either omit an effective
			// owner adjustment or emit an obsolete proposal. Own each release once.
			owner.released = release;
			const saved = committed.current;
			const origin = owner.crop;
			const gesture =
				interrupted ??
				({
					controlled,
					finish(event, commit, selection) {
						if (committed.current !== saved) return;
						const state = instance.get();
						if (state.src !== src || !natural || !state.natural || !sameDimensions(natural, state.natural)) return;
						const current = selection === undefined ? state.crop : selection;
						if (!owner.moved || !origin || !current || sameCrop(origin, current)) return;
						commit(current, { reason: owner.scaled ? "pinch" : "drag", event, source: sourceOf(event) });
					},
				} satisfies InterruptedDrag);
			finish({ event: release, gesture, moves, resume });
			return;
		}
		resume?.();
		queueMicrotask(() => moves.clear());
	}
	return { stop };
}

export function useDragTracking(
	instance: Instance,
	gesture: ReturnType<typeof useCropGesture>,
	onCommit: Commit,
	controlled: boolean,
) {
	const { dragStart, pointer, lastMoves, afterKey, committed } = gesture;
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
		release.observer?.detach();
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
			release.rendered = true;
			release.selection = instance.get().crop;
			const deferred = setTimeout(flush, 0);
			return () => clearTimeout(deferred);
		}
		// stopImmediatePropagation skips the trailing listener on the same node.
		// Only in that case is this render our first chance to read the owner's edit.
		if (release.observer?.needsSnapshot && !release.rendered) release.selection = instance.get().crop;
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
			doc?.defaultView?.removeEventListener("mouseup", finishBeforePress, true);
		}
		// A custom root can mount later or move to a different document.
		watch.current = (next) => {
			if (doc === next) return;
			detach();
			doc = next;
			doc.addEventListener("pointerdown", finishBeforePress, true);
			doc.addEventListener("pointermove", handleMove, true);
			doc.defaultView?.addEventListener("blur", handleBlur, true);
			// Observe compatibility mouseup before existing document captures can edit the owner.
			doc.defaultView?.addEventListener("mouseup", finishBeforePress, true);
		};
		const initial = instance.part("root").el?.ownerDocument;
		if (initial) watch.current(initial);

		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			if (dragging && !active) {
				dragStart.current = crop;
				const owner = dragging === "pan" ? Array.from(pointer.current.values()).at(-1) : moving;
				tracking = trackMoves(
					instance,
					{ dragStart, pointer, lastMoves, afterKey, committed },
					owner,
					finishRelease,
					isControlled.current,
				);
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
	}, [instance, feature, dragStart, pointer, lastMoves, afterKey, committed, flush]);
	return () => {
		const release = waiting.current;
		if (release && !release.event.eventPhase) flush();
	};
}
