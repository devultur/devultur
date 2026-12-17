import { type Context, createContext, useCallback, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { sourceOf } from "@ui-sdk/core";
import { type ImageCropperCropCommitDetails, type ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";
import { usePrimitive } from "@ui-sdk/react/primitive";
import { isCommand, type ProposedEdit, proposedEdit, useZoomCompletion } from "./crop-command";
import { bounds, type Crop, fitsPhoto, type Size, sameCrop, sameDimensions, sameTransform } from "./crop-geometry";
import { type PointerStart, useCropGesture, useDragTracking } from "./crop-gesture";
import { isHandleResize, markPinch } from "./crop-press";

// UI SDK beta.25 can expand a turn or aspect change past the new image bounds when
// a minimum is impossible. Fit the freshly proposed rectangle before the SDK passes
// that same object to the change handler, store and commit. Leave owner props alone.
function fitProposal(crop: Crop, natural: Size, options: ImageCropperOptions) {
	const { aspectRatio: aspect, minWidth = 1, minHeight = 1 } = options;
	const { width, height, maxWidth, maxHeight } = bounds(natural, crop.rotation, aspect);
	// A free turn swaps the dimensions, but the requested minima still apply to
	// their original axes. With a fixed ratio, grow both axes together.
	let newWidth = Math.max(minWidth, crop.width);
	let newHeight = Math.max(minHeight, crop.height);
	if (
		aspect &&
		aspect > 0 &&
		(newWidth !== crop.width || newHeight !== crop.height || crop.width > width || crop.height > height)
	) {
		newWidth = Math.max(newWidth, newHeight * aspect);
		newHeight = newWidth / aspect;
	}
	newWidth = Math.max(1, Math.round(Math.min(maxWidth, newWidth)));
	newHeight = Math.max(1, Math.round(Math.min(maxHeight, newHeight)));
	// When restoring a fixed-ratio minimum after a turn, setCrop has already
	// positioned the top-left corner. Preserve it wherever the new box fits.
	if (!aspect || newWidth < crop.width || newHeight < crop.height) {
		crop.x += Math.round((crop.width - newWidth) / 2);
		crop.y += Math.round((crop.height - newHeight) / 2);
	}
	crop.width = newWidth;
	crop.height = newHeight;
	crop.x = Math.max(0, Math.min(crop.x, width - crop.width));
	crop.y = Math.max(0, Math.min(crop.y, height - crop.height));
}

type CropperInstance = ReturnType<typeof imageCropper>;
type CropperState = ReturnType<CropperInstance["get"]>;
function atStart(starts: ReadonlyMap<string, PointerStart>, event: PointerEvent | undefined, state: CropperState) {
	if (!event) return false;
	const start = starts.get(event.pointerType);
	if (!start || start.pointerId !== event.pointerId) return false;
	const { natural, box, crop } = state;
	const edge = state.dragging ?? start.edge;
	if (!natural || !box || !crop) return false;
	// The SDK can skip the final pointer move when two proposals round to
	// the same rectangle. Snap in source pixels before that comparison.
	const { width, height } = bounds(natural, crop.rotation);
	const scale = Math.min(box.width / width, box.height / height);
	const sameX = Math.round(Math.abs(event.clientX - start.clientX) / scale) === 0;
	const sameY = Math.round(Math.abs(event.clientY - start.clientY) / scale) === 0;
	if (edge === "n" || edge === "s") return sameY;
	if (edge === "w" || edge === "e") return sameX;
	return sameX && sameY;
}

// The cancelled replacement can be narrower than the previous selection.
// In that case several pointer positions, including the origin, map to the
// same constrained box and the SDK only reports the first one.
function atMoveLimit(anchor: Crop, crop: Crop, natural: Size, options: ImageCropperOptions) {
	const fitted = { ...anchor };
	fitProposal(fitted, natural, options);
	return sameDimensions(fitted, crop) && fitted.x === crop.x && fitted.y === crop.y;
}

export const CropperContext: Context<CropperInstance | null> = createContext<CropperInstance | null>(null);

// SDK geometry uses the requested limits in whichever orientation comes next.
// Only the displayed handle range is capped and rounded to the current pixels.
export function handleMinimum(instance: CropperInstance | null, vertical: boolean) {
	if (!instance) return undefined;
	const { natural, crop, minWidth, minHeight, maxZoom, aspectRatio } = instance.get();
	if (!natural || !crop) return undefined;
	const { maxWidth, maxHeight } = bounds(natural, crop.rotation, aspectRatio);
	const width = Math.max(minWidth, maxWidth / maxZoom, aspectRatio ? minHeight * aspectRatio : 0);
	const height = Math.max(minHeight, maxHeight / maxZoom, aspectRatio ? minWidth / aspectRatio : 0);
	const minimum = vertical ? Math.min(height, maxHeight) : Math.min(width, maxWidth);
	return Math.max(1, Math.round(minimum));
}

export function useBoundedCropper(options: ImageCropperOptions) {
	const { onCropChange } = options;
	const [cancelledSource, setCancelledSource] = useState<string>();
	const load = useRef<{ image: Size | null; cancelled: boolean; accepted?: Crop } | null>(null);
	const gesture = useCropGesture();

	const proposal = useRef<ProposedEdit | null>(null);
	const { dragStart, pointer, lastMoves, committed } = gesture;
	function propose(crop: Crop, details: Extract<ImageCropperCropCommitDetails, { reason: "image-load" | "drag" }>) {
		let cancelled = false;
		onCropChange?.(
			{ ...crop },
			{
				...details,
				cancel: () => {
					cancelled = true;
				},
				get canceled() {
					return cancelled;
				},
			},
		);
		return !cancelled;
	}
	function recordLoad(image: Size | null, cancelled: boolean) {
		load.current = { image, cancelled };
		setCancelledSource(cancelled ? options.src : undefined);
	}
	// A cancelled image load can leave the old photo's rectangle under the
	// pointer. Once the new photo has an accepted crop, never restore an
	// out-of-bounds origin over it.
	function replacementFor(origin: Crop | null, natural: Size | null) {
		const accepted = load.current?.accepted;
		if (!origin || !natural || !accepted || load.current?.image !== natural) return;
		if (!fitsPhoto(origin, natural) && fitsPhoto(accepted, natural)) return accepted;
	}
	// An owner can cancel the proposal and synchronously commit an alternative.
	// That inner write takes precedence over the outer load in both SDK paths.
	function finishLoad(image: Size | null, previous: Crop | null, cancelled: boolean): boolean {
		const current = handle.instance.get();
		if (current.natural !== image) return false;
		const replaced = current.crop !== previous;
		recordLoad(image, cancelled && !replaced);
		return !replaced;
	}
	const handle = usePrimitive(imageCropper, {
		...options,
		onCropChange(crop, details) {
			finishPreviousRelease();
			const state = handle.instance.get();
			const { natural, crop: previous, dragging } = state;
			if (
				dragging &&
				(details.reason === "drag" || details.reason === "pinch") &&
				gesture.photo.current?.src !== state.src
			)
				return details.cancel();
			const resizing = isHandleResize(details, dragging);
			// On cancellation the SDK clears dragging before handing back the original
			// object. It can already belong to the app and may even be frozen.
			const event = details.reason === "drag" ? details.event : undefined;
			const start = event && pointer.current.get(event.pointerType);
			// The SDK flushes moves before rollback. Suppress the discarded controlled preview.
			if (dragging && options.crop && start?.cancelled && start.pointerId === event?.pointerId) return details.cancel();
			if (start && start.pointerId === event?.pointerId && dragging) dragStart.current = start.crop;
			const restoring = crop === dragStart.current || crop === start?.crop;
			if (natural && !restoring) fitProposal(crop, natural, options);
			// The SDK measures drag offsets from pointer-down. When an edge
			// returns to its starting size, rounding must preserve that anchor.
			const anchor = dragStart.current;
			const replacement = details.reason === "drag" ? replacementFor(start?.crop ?? anchor, natural) : undefined;
			if (restoring && replacement && details.reason === "drag") {
				// Escape and pointercancel hand back the original object. It can be frozen.
				details.cancel();
				if (sameCrop(replacement, previous) || !propose(replacement, details)) return;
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
				if (blockedKey || (previous.x === crop.x && previous.y === crop.y)) return details.cancel();
			}
			const apply = () => {
				onCropChange?.(crop, details);
			};
			if (options.crop && isCommand(details.reason)) flushSync(apply);
			else apply();
			if (options.crop && !details.canceled)
				proposal.current = proposedEdit(proposal.current, previous, crop, details.reason, state.src);
			if (details.reason === "pinch" && !details.canceled) markPinch(pointer.current);
			if (start && dragging && !details.canceled) start.moved = true;
			// The previous rectangle can survive a cancelled replacement.
			if (details.reason === "image-load") finishLoad(natural, previous, details.canceled);
		},
		onCropCommit(next, details) {
			const pointerCommit = details.reason === "drag" || details.reason === "pinch";
			if (pointerCommit && gesture.photo.current && gesture.photo.current.src !== handle.instance.get().src) return;
			if (
				pointerCommit &&
				details.event &&
				Array.from(pointer.current.values()).some((contact) => contact.released === details.event)
			)
				return;
			const current = handle.instance.get().crop;
			const edit = proposal.current;
			// A synchronous command can render a correction before the SDK commits.
			const series = details.reason === "wheel" || details.reason === "zoom-input";
			const zoom = series || isCommand(details.reason);
			if (series) proposal.current = null;
			if (series && options.crop && edit?.src !== handle.instance.get().src) return;
			const accepted = options.crop && current && edit?.next === next && (zoom || current !== edit.previous);
			if (accepted && zoom && sameCrop(current, edit.origin)) return;
			handleCommit(accepted ? current : next, details);
		},
	});
	function handleCommit(crop: Crop, details: ImageCropperCropCommitDetails): void {
		const state = handle.instance.get();
		const { natural, src } = state;
		// Each SDK step consumes the drag commit and sets the baseline for further moves.
		if (state.dragging && details.reason !== "drag" && details.reason !== "pinch" && details.reason !== "image-load") {
			lastMoves.current.clear();
			gesture.afterKey.current = {
				controlled: options.crop !== undefined,
				finish(event, commit, selection) {
					const current = handle.instance.get();
					const released = selection === undefined ? current.crop : selection;
					if (options.crop && committed.current !== crop) return;
					// Remounting the same photo creates a new size object.
					if (current.src !== src || !natural || !current.natural || !sameDimensions(natural, current.natural)) return;
					if (!released || sameCrop(crop, released)) return;
					const source = sourceOf(event);
					const reason = pointer.current.get(event.pointerType)?.scaled ? "pinch" : "drag";
					commit(released, { reason, event, source });
				},
			};
		}
		const event = details.reason === "drag" ? details.event : undefined;
		const start = event && pointer.current.get(event.pointerType);
		const origin = start && start.pointerId === event?.pointerId ? start.crop : dragStart.current;
		const replacement = details.reason === "drag" ? replacementFor(origin, natural) : undefined;
		if (replacement && (sameCrop(replacement, crop) || (!options.crop && sameCrop(replacement, state.crop)))) return;
		// When several pointer positions hit the same image boundary, the SDK
		// suppresses the final move. Only a return to the origin rolls it back.
		const last = details.reason === "drag" && details.event && lastMoves.current.get(details.event.pointerType);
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
			const restore = propose(target, { ...details, event: last });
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
		if (details.reason === "image-load" && load.current?.image !== natural) {
			const cancelled = !propose(crop, details);
			if (!finishLoad(natural, crop, cancelled)) return;
		}
		// A preview may be rolled back by Escape, pointercancel or a return
		// to the starting position. Only an effective edit commits.
		if (load.current?.cancelled && details.reason !== "image-load" && details.reason !== "aspect-ratio-change")
			recordLoad(natural, false);
		if (load.current?.image === natural && load.current.cancelled) return;
		if (load.current?.image === natural) load.current.accepted = crop;
		committed.current = crop;
		options.onCropCommit?.(crop, details);
	}
	const { instance } = handle;
	useZoomCompletion(instance, proposal, handleCommit);
	const finishPreviousRelease = useDragTracking(instance, gesture, handleCommit, options.crop !== undefined);
	const readSelection = () => instance.get().crop !== null;
	const hasCrop = useSyncExternalStore(instance.subscribe, readSelection, () => false);
	const hasSelection = hasCrop && (options.crop !== undefined || options.src !== cancelledSource);
	const getImageSize = useCallback((): Size | null => instance.get().natural, [instance]);
	return { handle, getImageSize, hasSelection };
}
