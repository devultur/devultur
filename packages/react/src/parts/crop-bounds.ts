import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type ImageCrop, type ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";
import { usePrimitive } from "@ui-sdk/react/primitive";

type Size = { width: number; height: number };
type Crop = Required<ImageCrop>;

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

// The SDK rounds the actual crop to whole pixels but rounds each ARIA minimum
// up. Bound the latter to the nearest reachable pixel on the opposite axis.
function reachableMinimum(value: number, ratio?: number) {
	if (!ratio || ratio <= 0) return value;
	return Math.min(value, Math.round(value / ratio) * ratio);
}

type Limits = Pick<ImageCropperOptions, "minWidth" | "minHeight">;

// The handles should advertise only reachable limits. The confirm still enforces
// the original minimum and reads the actual image dimensions at the time of use.
export function useBoundedCropper(options: ImageCropperOptions) {
	const { minWidth, minHeight, aspectRatio, onCropChange } = options;
	const [limits, setLimits] = useState<Limits>();
	const [cancelledSource, setCancelledSource] = useState<string>();
	const load = useRef<{ image: Size | null; cancelled: boolean } | null>(null);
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
		minWidth: reachableMinimum(Math.min(minWidth ?? 1, limits?.minWidth ?? Infinity), aspectRatio),
		minHeight: reachableMinimum(
			Math.min(minHeight ?? 1, limits?.minHeight ?? Infinity),
			aspectRatio ? 1 / aspectRatio : undefined,
		),
		onCropChange(crop, details) {
			const { natural, crop: previous } = handle.instance.get();
			if (natural) fitProposal(crop, natural, options);
			onCropChange?.(crop, details);
			// On a cancelled load the SDK can retain the previous photo's rectangle.
			// A queued aspect change can subsequently resize that stale crop.
			if (details.reason === "image-load") finishLoad(natural, previous, details.canceled);
			else if (load.current?.cancelled && !details.canceled && details.reason !== "aspect-ratio-change")
				recordLoad(natural, false);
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
			if (load.current?.image === natural && load.current.cancelled) return;
			options.onCropCommit?.(crop, details);
		},
	});
	const { instance } = handle;
	const hasCrop = useSyncExternalStore(
		instance.subscribe,
		() => instance.get().crop !== null,
		() => false,
	);
	const hasSelection = hasCrop && (options.crop !== undefined || options.src !== cancelledSource);
	const getImageSize = useCallback((): Size | null => instance.get().natural, [instance]);
	useLayoutEffect(() => {
		let previous: Size | null | undefined;
		let rotation: number | undefined;
		function reconcile() {
			const { natural, crop } = instance.get();
			if (previous === natural && rotation === crop?.rotation) return;
			previous = natural;
			rotation = crop?.rotation;
			if (!natural) return setLimits(undefined);
			const { maxWidth, maxHeight } = bounds(natural, rotation ?? 0, aspectRatio);
			setLimits({ minWidth: maxWidth, minHeight: maxHeight });
		}
		reconcile();
		return instance.subscribe(reconcile);
	}, [instance, aspectRatio]);
	return { handle, getImageSize, hasSelection };
}
