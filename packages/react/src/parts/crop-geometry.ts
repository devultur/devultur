import type { ImageCrop } from "@ui-sdk/core/image-cropper";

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
