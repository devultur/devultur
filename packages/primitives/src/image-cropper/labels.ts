import type { ImageCropperHandlePosition } from "@ui-sdk/core/image-cropper";
import type { CropRect } from "./bake";

/** Text and accessible names for the default image cropper. */
export interface ImageCropperLabels {
	image: string;
	selection: string;
	selectionRole: string;
	handleRole: string;
	handles: Record<ImageCropperHandlePosition, string>;
	zoom: string;
	confirm: string;
	processing: string;
	/** Overrides the SDK's live English description of the crop in image pixels. */
	describeCrop?: (crop: CropRect, part: "selection" | "handle") => string;
}

export const defaultImageCropperLabels: ImageCropperLabels = {
	image: "Image to crop",
	selection: "Crop",
	selectionRole: "crop area",
	handleRole: "resize handle",
	handles: {
		nw: "Top left corner",
		n: "Top edge",
		ne: "Top right corner",
		e: "Right edge",
		se: "Bottom right corner",
		s: "Bottom edge",
		sw: "Bottom left corner",
		w: "Left edge",
	},
	zoom: "Zoom",
	confirm: "Crop image",
	processing: "Processing…",
	describeCrop: ({ width, height, x, y }, part) => {
		const size = `${width} by ${height} pixels`;
		return part === "selection" ? `${size}, at ${x}, ${y}` : size;
	},
};
