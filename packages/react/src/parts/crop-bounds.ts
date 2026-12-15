import {
	type Context,
	createContext,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import {
	type ImageCrop,
	type ImageCropperCropChangeDetails,
	type ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";
import { usePrimitive } from "@ui-sdk/react/primitive";

type Size = { width: number; height: number };
type Crop = Required<ImageCrop>;

function sameDimensions(a: Crop, b: Crop) {
	return a.width === b.width && a.height === b.height;
}

function sameTransform(a: Crop, b: Crop) {
	return a.rotation === b.rotation && a.flipX === b.flipX && a.flipY === b.flipY;
}

function bounds(natural: Size, rotation: number, aspect?: number) {
	const turned = rotation % 180 !== 0;
	const width = turned ? natural.height : natural.width;
	const height = turned ? natural.width : natural.height;
	const ratio = aspect && aspect > 0 ? aspect : undefined;
	return {
		width,
		height,
		maxWidth: ratio ? Math.min(width, height * ratio) : width,
		maxHeight: ratio ? Math.min(height, width / ratio) : height,
	};
}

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
export const CropperContext: Context<CropperInstance | null> = createContext<CropperInstance | null>(null);

// The SDK rounds before notifying us. An edge can shift by one pixel while
// the rounded size stays unchanged. Identify the interaction by its handle.
function isHandleResize(
	details: ImageCropperCropChangeDetails,
	dragging: ReturnType<CropperInstance["get"]>["dragging"],
) {
	if (details.reason === "drag") return dragging !== null && dragging !== "move" && dragging !== "pan";
	if (details.reason !== "step-key") return false;
	const target = details.event?.target as Element | null;
	return !!target?.closest?.('[data-slot="image-cropper-handle"]');
}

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
	const load = useRef<{ image: Size | null; cancelled: boolean } | null>(null);
	const dragStart = useRef<Crop | null>(null);
	function recordLoad(image: Size | null, cancelled: boolean) {
		load.current = { image, cancelled };
		setCancelledSource(cancelled ? options.src : undefined);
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
			const { natural, crop: previous, dragging } = handle.instance.get();
			const resizing = isHandleResize(details, dragging);
			if (natural) fitProposal(crop, natural, options);
			// The SDK measures drag offsets from pointer-down. When an edge
			// returns to its starting size, rounding must preserve that anchor.
			const anchor = dragStart.current;
			if (
				resizing &&
				details.reason === "drag" &&
				anchor &&
				sameDimensions(anchor, crop) &&
				sameTransform(anchor, crop)
			) {
				crop.x = anchor.x;
				crop.y = anchor.y;
			}
			// Moves and new photos can legitimately keep the same dimensions.
			if (
				previous &&
				details.reason !== "image-load" &&
				sameDimensions(previous, crop) &&
				sameTransform(previous, crop)
			) {
				if (resizing || (previous.x === crop.x && previous.y === crop.y)) return details.cancel();
			}
			onCropChange?.(crop, details);
			// On a cancelled load the SDK can retain the previous photo's rectangle.
			// A queued aspect change can subsequently resize that stale crop.
			if (details.reason === "image-load") finishLoad(natural, previous, details.canceled);
		},
		onCropCommit(crop, details) {
			const { natural } = handle.instance.get();
			// The SDK skips change for equal rectangles across two photos, then
			// commits the old rectangle. Offer this photo its own cancellation.
			if (details.reason === "image-load" && load.current?.image !== natural) {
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
				if (!finishLoad(natural, crop, cancelled)) return;
			}
			// A preview may be rolled back by Escape, pointercancel or a return
			// to the starting position. Only an effective edit commits.
			if (load.current?.cancelled && details.reason !== "image-load" && details.reason !== "aspect-ratio-change")
				recordLoad(natural, false);
			if (load.current?.image === natural && load.current.cancelled) return;
			options.onCropCommit?.(crop, details);
		},
	});
	const { instance } = handle;
	useLayoutEffect(() => {
		const unsubscribe = instance.subscribe(() => {
			const { dragging, crop } = instance.get();
			dragStart.current = dragging ? (dragStart.current ?? crop) : null;
		});
		return () => {
			unsubscribe();
			dragStart.current = null;
		};
	}, [instance]);
	const hasCrop = useSyncExternalStore(
		instance.subscribe,
		() => instance.get().crop !== null,
		() => false,
	);
	const hasSelection = hasCrop && (options.crop !== undefined || options.src !== cancelledSource);
	const getImageSize = useCallback((): Size | null => instance.get().natural, [instance]);
	return { handle, getImageSize, hasSelection };
}
