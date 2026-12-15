import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from "react";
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
function fitProposal(crop: Crop, natural: Size, aspect?: number) {
	const { width, height, maxWidth, maxHeight } = bounds(natural, crop.rotation, aspect);
	if (crop.width > width || crop.height > height) {
		const newWidth = Math.max(1, Math.round(maxWidth));
		const newHeight = Math.max(1, Math.round(maxHeight));
		crop.x += Math.round((crop.width - newWidth) / 2);
		crop.y += Math.round((crop.height - newHeight) / 2);
		crop.width = newWidth;
		crop.height = newHeight;
	}
	crop.x = Math.max(0, Math.min(crop.x, width - crop.width));
	crop.y = Math.max(0, Math.min(crop.y, height - crop.height));
}

type Limits = Pick<ImageCropperOptions, "minWidth" | "minHeight">;

// The handles should advertise only reachable limits. The confirm still enforces
// the original minimum and reads the actual image dimensions at the time of use.
export function useBoundedCropper(options: ImageCropperOptions) {
	const { minWidth, minHeight, aspectRatio, onCropChange } = options;
	const [limits, setLimits] = useState<Limits>();
	const [cancelledSource, setCancelledSource] = useState<string>();
	const handle = usePrimitive(imageCropper, {
		...options,
		minWidth: Math.min(minWidth ?? 1, limits?.minWidth ?? Infinity),
		minHeight: Math.min(minHeight ?? 1, limits?.minHeight ?? Infinity),
		onCropChange(crop, details) {
			const { natural } = handle.instance.get();
			if (natural) fitProposal(crop, natural, aspectRatio);
			onCropChange?.(crop, details);
			// On a cancelled load the SDK can retain the previous photo's rectangle.
			// A queued aspect change can subsequently resize that stale crop.
			if (details.reason === "image-load") setCancelledSource(details.canceled ? options.src : undefined);
			else if (cancelledSource && !details.canceled && details.reason !== "aspect-ratio-change")
				setCancelledSource(undefined);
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
