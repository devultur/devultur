import type { ImageCrop, ImageCropperOptions, imageCropper } from "@ui-sdk/core/image-cropper";
import type { PointerStart } from "./crop-gesture";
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
export function fitProposal(crop: Crop, natural: Size, options: ImageCropperOptions, previous?: Crop | null) {
	const { aspectRatio: aspect, minWidth = 1, minHeight = 1 } = options;
	const { width, height, maxWidth, maxHeight } = bounds(natural, crop.rotation, aspect);
	// Free zoom uses the current ratio. The SDK's free handle constraints
	// still apply to both axes, so enforce them before rounding the origin.
	const maxZoom = options.maxZoom ?? 10;
	if (!aspect && options.mode !== "frame" && maxZoom > 0) {
		const floorWidth = Math.round(width / maxZoom);
		const floorHeight = Math.round(height / maxZoom);
		if (crop.width < floorWidth || crop.height < floorHeight) {
			// The SDK has already rounded the proposal. Use the accepted
			// rectangle for the zoom center and ratio so repeated zooms are stable.
			const anchor = previous && sameTransform(previous, crop) ? previous : crop;
			const factor = Math.max(floorWidth / anchor.width, floorHeight / anchor.height);
			const scaledWidth = Math.round(anchor.width * factor);
			const scaledHeight = Math.round(anchor.height * factor);
			crop.x = anchor.x + Math.floor((anchor.width - scaledWidth) / 2);
			crop.y = anchor.y + Math.floor((anchor.height - scaledHeight) / 2);
			crop.width = scaledWidth;
			crop.height = scaledHeight;
		}
	}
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

type CropperState = ReturnType<ReturnType<typeof imageCropper>["get"]>;
export function atStart(
	starts: ReadonlyMap<string, PointerStart>,
	event: PointerEvent | undefined,
	state: CropperState,
) {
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
export function atMoveLimit(anchor: Crop, crop: Crop, natural: Size, options: ImageCropperOptions) {
	const fitted = { ...anchor };
	fitProposal(fitted, natural, options);
	return sameDimensions(fitted, crop) && fitted.x === crop.x && fitted.y === crop.y;
}

// SDK geometry uses the requested limits in whichever orientation comes next.
// Only the displayed handle range is capped and rounded to the current pixels.
export function handleMinimum(instance: ReturnType<typeof imageCropper> | null, vertical: boolean) {
	if (!instance) return undefined;
	const { natural, crop, minWidth, minHeight, maxZoom, aspectRatio } = instance.get();
	if (!natural || !crop) return undefined;
	const { maxWidth, maxHeight } = bounds(natural, crop.rotation, aspectRatio);
	const width = Math.max(minWidth, maxWidth / maxZoom, aspectRatio ? minHeight * aspectRatio : 0);
	const height = Math.max(minHeight, maxHeight / maxZoom, aspectRatio ? minWidth / aspectRatio : 0);
	const minimum = vertical ? Math.min(height, maxHeight) : Math.min(width, maxWidth);
	return Math.max(1, Math.round(minimum));
}
