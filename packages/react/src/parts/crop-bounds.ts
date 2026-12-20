import { type Context, createContext, useCallback, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { sourceOf } from "@ui-sdk/core";
import type { ImageCropperCropCommitDetails, ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";
import {
	isCommand,
	type ProposedEdit,
	proposeCrop,
	proposedEdit,
	useCommandPhoto,
	useCommandTracking,
	useControllerCompletion,
} from "./crop-command";
import {
	atMoveLimit,
	atStart,
	type Crop,
	fitProposal,
	fitsPhoto,
	type Size,
	sameCrop,
	sameDimensions,
	sameTransform,
} from "./crop-geometry";
import { useCropGesture, useDragTracking } from "./crop-gesture";
import { isHandleResize, markPinch, stationaryPan } from "./crop-press";
import { useCropPrimitive } from "./crop-steps";

type CropperInstance = ReturnType<typeof imageCropper>;
export const CropperContext: Context<CropperInstance | null> = createContext<CropperInstance | null>(null);

export function useBoundedCropper(options: ImageCropperOptions) {
	const { onCropChange } = options;
	const [cancelledSource, setCancelledSource] = useState<{ src: string | undefined; empty: boolean }>();
	const { photo, currentPhoto } = useCommandPhoto(options.src);
	const load = useRef<{ photo: typeof photo; image: Size | null; cancelled: boolean; accepted?: Crop } | null>(null);
	const gesture = useCropGesture(currentPhoto);
	const proposal = useRef<ProposedEdit | null>(null);
	const { dragStart, pointer, lastMoves, committed } = gesture;
	function recordLoad(image: Size | null, cancelled: boolean) {
		load.current = { photo, image, cancelled };
		setCancelledSource(cancelled ? { src: options.src, empty: !handle.instance.get().crop } : undefined);
	}
	// A cancelled image load can leave the old photo's rectangle under the
	// pointer. Once the new photo has an accepted crop, never restore an
	// out-of-bounds origin over it.
	function replacementFor(origin: Crop | null, natural: Size | null) {
		const accepted = load.current?.accepted;
		if (!origin || !natural || !accepted || load.current?.photo !== photo) return;
		if (!fitsPhoto(origin, natural) && fitsPhoto(accepted, natural)) return accepted;
	}
	// An owner can cancel the proposal and synchronously commit an alternative.
	// That inner write takes precedence over the outer load in both SDK paths.
	function finishLoad(image: Size | null, previous: Crop | null, cancelled: boolean): boolean {
		const current = handle.instance.get();
		// The SDK marks cropFor before proposing, even when identical geometry
		// skips the change callback. Both paths must allow the new load to run.
		if (currentPhoto.current !== photo) {
			if (!current.natural && current.cropFor === photo.src)
				handle.instance.part("root").store.set({ cropFor: undefined });
			return false;
		}
		if (current.natural !== image) return false;
		const replaced = current.crop !== previous;
		recordLoad(image, cancelled && !replaced);
		return !replaced;
	}
	const { handle, writing, afterOwner } = useCropPrimitive({
		...options,
		disabled: options.disabled || (!options.crop && cancelledSource?.empty && cancelledSource.src === options.src),
		onCropChange(crop, details) {
			finishPreviousRelease();
			const state = handle.instance.get();
			const { natural } = state;
			const previous = writing.current?.previous ?? state.crop;
			const dragging = issuing.current ? null : state.dragging;
			if (
				dragging &&
				(details.reason === "drag" || details.reason === "pinch") &&
				gesture.photo.current?.src !== state.src
			)
				return details.cancel();
			if (
				!issuing.current &&
				(details.reason === "drag" || details.reason === "pinch") &&
				gesture.photo.current &&
				sameCrop(crop, stationaryPan(pointer.current)?.crop ?? null)
			)
				return details.cancel();
			const resizing = !issuing.current && isHandleResize(details, dragging);
			// On cancellation the SDK clears dragging before handing back the original
			// object. It can already belong to the app and may even be frozen.
			const event = !issuing.current && details.reason === "drag" ? details.event : undefined;
			const start = event && pointer.current.get(event.pointerType);
			// The SDK flushes moves before rollback. Suppress the discarded controlled preview.
			if (dragging && options.crop && start?.cancelled && start.pointerId === event?.pointerId) return details.cancel();
			if (start && start.pointerId === event?.pointerId && dragging) dragStart.current = start.crop;
			const restoring = crop === dragStart.current || crop === start?.crop;
			const zooming = issuing.current || details.reason === "zoom-key" || details.reason === "zoom-input";
			if (natural && !restoring)
				fitProposal(crop, natural, options, zooming ? (writing.current?.from ?? previous) : null);
			// The SDK measures drag offsets from pointer-down. When an edge
			// returns to its starting size, rounding must preserve that anchor.
			const anchor = dragStart.current;
			const replacement =
				!issuing.current && details.reason === "drag" ? replacementFor(start?.crop ?? anchor, natural) : undefined;
			if (restoring && replacement && details.reason === "drag") {
				// Escape and pointercancel hand back the original object. It can be frozen.
				details.cancel();
				if (sameCrop(replacement, previous) || !proposeCrop(onCropChange, replacement, details)) return;
				const current = handle.instance.get();
				if (!options.crop && current.natural === natural && current.crop === previous)
					handle.instance.part("root").store.set({ crop: replacement });
				return;
			}
			const restoresOrigin =
				details.reason === "drag" &&
				anchor &&
				sameTransform(anchor, crop) &&
				(resizing || dragging === "move") &&
				((resizing && sameDimensions(anchor, crop)) || atStart(pointer.current, details.event, state));
			if (restoresOrigin) {
				// The commit fallback is only for moves the SDK skipped. Never ask
				// the application a second time after it declines this restoration.
				if (event && lastMoves.current.get(event.pointerType) === event) lastMoves.current.delete(event.pointerType);
				Object.assign(crop, replacement ?? anchor);
			}
			// Moves and new photos can legitimately keep the same dimensions.
			if (
				previous &&
				details.reason !== "image-load" &&
				sameDimensions(previous, crop) &&
				sameTransform(previous, crop)
			) {
				// Keys resize from the previous crop. A drag resizes from pointer-down,
				// so a preview or keyboard edit of the same size can have a different origin.
				const blockedKey = resizing && details.reason === "step-key";
				if (blockedKey || (!issuing.current && previous.x === crop.x && previous.y === crop.y)) return details.cancel();
			}
			const prior = proposal.current;
			const controlledPan =
				!issuing.current && dragging === "pan" && (details.reason === "drag" || details.reason === "pinch");
			const apply = () => {
				onCropChange?.(crop, details);
			};
			if (options.crop && (controlledPan || (!issuing.current && details.event && isCommand(details.reason))))
				flushSync(apply);
			else apply();
			const accepted = handle.instance.get().crop;
			if (controlledPan && options.crop && accepted && sameCrop(accepted, previous)) return details.cancel();
			const replaced = currentPhoto.current !== photo;
			if (replaced) details.cancel();
			// Source initialization has its own acceptance record. In the uncontrolled
			// case there is no owner correction to reconcile after loading.
			if (!issuing.current && details.reason === "image-load") {
				finishLoad(natural, previous, details.canceled);
				if (replaced || !options.crop) return;
			}
			// A nested write supersedes its caller. A rejected command on this
			// photo leaves a previously accepted wheel or slider series alone.
			if (
				(!details.canceled && proposal.current === prior) ||
				(replaced && (issuing.current || isCommand(details.reason)))
			) {
				proposal.current = proposedEdit(prior, previous, crop, details, { photo, controller: issuing.current });
				if (
					!issuing.current &&
					dragging === "pan" &&
					stationaryPan(pointer.current) &&
					(details.reason === "wheel" || details.reason === "zoom-input")
				)
					gesture.afterKey.current = null;
			}
			if (!issuing.current && details.reason === "pinch" && !details.canceled) markPinch(pointer.current);
			if (start && dragging && !details.canceled) start.moved = true;
		},
		onCropCommit(next, details) {
			const edit = proposal.current;
			const command = issuing.current || details.reason === "aspect-ratio-change";
			const pointerCommit = !command && (details.reason === "drag" || details.reason === "pinch");
			if (pointerCommit && gesture.photo.current && stationaryPan(pointer.current)) return;
			if (pointerCommit && gesture.photo.current && gesture.photo.current.src !== handle.instance.get().src) return;
			if (
				pointerCommit &&
				details.event &&
				Array.from(pointer.current.values()).some((contact) => contact.released === details.event)
			)
				return;
			const current = handle.instance.get().crop;
			// A synchronous command can render a correction before the SDK commits.
			const series = !command && (details.reason === "wheel" || details.reason === "zoom-input");
			const zoom = command || series || isCommand(details.reason);
			if (series && edit?.reason !== details.reason) return;
			if (series) proposal.current = null;
			if ((command || isCommand(details.reason)) && edit?.reason === details.reason && edit.photo !== photo) return;
			if (command && writing.current?.followups && writing.current.rendered) {
				proposal.current = null;
				if (writing.current.matched) return;
				if (sameCrop(writing.current.rendered, writing.current.previous ?? null)) return;
				return handleCommit(writing.current.rendered, details, true);
			}
			if (options.crop && command && edit?.next === next && (current === edit.previous || writing.current?.from))
				return deferCommand({ edit, details });
			if (edit?.pendingZoom && current && sameCrop(current, edit.previous) && edit.reason === details.reason) {
				proposal.current = edit.pendingZoom;
				return;
			}
			if (command) proposal.current = null;
			const accepted = options.crop && current && edit?.next === next && (zoom || current !== edit.previous);
			if (accepted && zoom && sameCrop(current, edit.origin)) return;
			handleCommit(accepted ? current : next, details, issuing.current);
		},
	});
	function handleCommit(crop: Crop, details: ImageCropperCropCommitDetails, controller = false): void {
		const state = handle.instance.get();
		const { natural } = state;
		// Each SDK step consumes the drag commit and sets the baseline for further moves.
		if (
			state.dragging &&
			(controller || (details.reason !== "drag" && details.reason !== "pinch" && details.reason !== "image-load"))
		) {
			lastMoves.current.clear();
			gesture.afterKey.current = {
				controlled: options.crop !== undefined,
				finish(event, commit, selection) {
					const current = handle.instance.get();
					const released = selection === undefined ? current.crop : selection;
					if (options.crop && committed.current !== crop) return;
					// Remounting the same photo creates a new size object.
					if (currentPhoto.current !== photo) return;
					if (!natural || !current.natural || !sameDimensions(natural, current.natural)) return;
					if (!released || sameCrop(crop, released)) return;
					const source = sourceOf(event);
					const reason = pointer.current.get(event.pointerType)?.scaled ? "pinch" : "drag";
					commit(released, { reason, event, source });
				},
			};
		}
		const event = !controller && details.reason === "drag" ? details.event : undefined;
		const start = event && pointer.current.get(event.pointerType);
		const origin = start && start.pointerId === event?.pointerId ? start.crop : dragStart.current;
		const replacement = !controller && details.reason === "drag" ? replacementFor(origin, natural) : undefined;
		if (replacement && (sameCrop(replacement, crop) || (!options.crop && sameCrop(replacement, state.crop)))) return;
		// When several pointer positions hit the same image boundary, the SDK
		// suppresses the final move. Only a return to the origin rolls it back.
		const last =
			!controller && details.reason === "drag" && details.event && lastMoves.current.get(details.event.pointerType);
		if (
			details.reason === "drag" &&
			last &&
			origin &&
			natural &&
			details.event?.pointerId === last.pointerId &&
			state.crop === crop &&
			atStart(pointer.current, last, state) &&
			(replacement || (load.current?.cancelled && atMoveLimit(origin, crop, natural, options)))
		) {
			const target = replacement ?? origin;
			const restore = proposeCrop(onCropChange, target, { ...details, event: last });
			const current = handle.instance.get();
			if (current.crop !== crop || current.natural !== natural) return;
			// Rejecting the restoration keeps the last accepted preview as the
			// commit. Only an accepted restoration ends the drag without one.
			if (restore) {
				// setCrop would clamp the original rectangle a second time.
				if (!options.crop) handle.instance.part("root").store.set({ crop: target });
				return;
			}
		}
		// The SDK skips change for equal rectangles across two photos, then
		// commits the old rectangle. Offer this photo its own cancellation.
		if (!controller && details.reason === "image-load" && load.current?.image !== natural) {
			if (!natural) return;
			const cancelled = !proposeCrop(onCropChange, crop, details);
			if (!finishLoad(natural, crop, cancelled)) return;
		}
		// A preview may be rolled back by Escape, pointercancel or a return
		// to the starting position. Only an effective edit commits.
		if (
			load.current?.cancelled &&
			(controller || (details.reason !== "image-load" && details.reason !== "aspect-ratio-change"))
		)
			recordLoad(natural, false);
		if (load.current?.photo === photo && load.current.cancelled) return;
		if (load.current?.photo === photo) load.current.accepted = crop;
		committed.current = crop;
		options.onCropCommit?.(crop, details);
	}
	const { instance } = handle;
	const issuing = useCommandTracking(instance, proposal, handleCommit, pointer, cancelledSource?.src);
	const deferCommand = useControllerCompletion(
		instance,
		proposal,
		(crop, details) => afterOwner(crop, () => handleCommit(crop, details, true)),
		{ photo, writing, controlled: options.crop },
	);
	const finishPreviousRelease = useDragTracking(instance, gesture, handleCommit, options.crop !== undefined);
	const readSelection = () => instance.get().crop !== null;
	const hasCrop = useSyncExternalStore(instance.subscribe, readSelection, () => false);
	const hasSelection = hasCrop && (options.crop !== undefined || options.src !== cancelledSource?.src);
	const getImageSize = useCallback((): Size | null => instance.get().natural, [instance]);
	return { handle, getImageSize, hasSelection };
}
