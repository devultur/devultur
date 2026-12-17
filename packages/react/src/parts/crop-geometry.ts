import type { ImageCrop, ImageCropperOptions } from "@ui-sdk/core/image-cropper";

export type Size = { width: number; height: number };
export type Crop = Required<ImageCrop>;

export function sameDimensions(a: Size, b: Size) {
	return a.width === b.width && a.height === b.height;
}

export function sameTransform(a: Crop, b: Crop) {
	return a.rotation === b.rotation && a.flipX === b.flipX && a.flipY === b.flipY;
}

export function sameCrop(a: Crop, b: Crop | null) {
	return b && a.x === b.x && a.y === b.y && sameDimensions(a, b) && sameTransform(a, b);
}

export function fitsPhoto(crop: Crop, natural: Size) {
	const { width, height } = bounds(natural, crop.rotation);
	return crop.x >= 0 && crop.y >= 0 && crop.x + crop.width <= width && crop.y + crop.height <= height;
}

export function bounds(natural: Size, rotation: number, aspect?: number) {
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
export function fitProposal(crop: Crop, natural: Size, options: ImageCropperOptions) {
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
