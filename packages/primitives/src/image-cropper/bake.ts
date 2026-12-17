// Bakes a crop into a new image file: the image turned as its EXIF says, as the cropper shows it, then cut, turned
// and flipped by ui-sdk's `cropImage`, capped in width and encoded. Browser-only.
import { cropImage, type ImageCrop } from "@ui-sdk/core/image";

/**
 * A crop in the image's own pixels, as an image cropper hands it back: `x`, `y`, `width` and `height` from the top
 * left of the image as it shows, with its `rotation`, `flipX` and `flipY`.
 */
export type CropRect = ImageCrop;

export type BakeOutputFormat = "webp" | "png" | "jpeg";

export interface BakeOptions {
	/** Output format. A browser that can't write it writes PNG, which the file's `type` and name say. Default `webp`. */
	outputFormat?: BakeOutputFormat;
	/** Cap on output width (px). Retina is served by delivery (`<Image w>`), not baked in. Default 2048. */
	maxWidth?: number;
	/** Quality 0-1 for webp/jpeg. Default 0.82. */
	quality?: number;
	/**
	 * `"circle"` keeps the ellipse inside the crop and leaves the corners transparent, which PNG and WebP keep and
	 * JPEG fills with black. Default `"rectangle"`.
	 */
	shape?: "rectangle" | "circle";
}

/**
 * Output size derived from the crop, capping the width at `maxWidth` without distorting (preserves the crop's
 * aspect ratio). Pure → testable without a canvas.
 */
export function computeOutputSize(
	cropWidth: number,
	cropHeight: number,
	maxWidth: number,
): { width: number; height: number } {
	if (cropWidth <= 0 || cropHeight <= 0) return { width: 0, height: 0 };
	const scale = cropWidth > maxWidth ? maxWidth / cropWidth : 1;
	return { width: Math.round(cropWidth * scale), height: Math.round(cropHeight * scale) };
}

type CropSettings = NonNullable<Parameters<typeof cropImage>[2]>;

// SVG, with or without parameters like `;charset=utf-8`.
const isVector = (source: Blob) => /^image\/svg\+xml\s*(?:;|$)/i.test(source.type);

// No bitmap decodes an SVG: it's read as an `<img>`, from a URL let go once it's drawn, and named after the file.
async function cropVector(source: Blob, crop: CropRect, settings: CropSettings): Promise<File> {
	const url = URL.createObjectURL(source);
	try {
		const baked = await cropImage(url, crop, settings);
		const base = source instanceof File ? source.name.replace(/\.[^.]*$/, "") : "";
		return base
			? new File([baked], `${base}${baked.name.slice(baked.name.lastIndexOf("."))}`, { type: baked.type })
			: baked;
	} finally {
		URL.revokeObjectURL(url);
	}
}

/**
 * Bakes an image's crop into a new `File` (destructive bake), named after the source file with the extension of what
 * the browser wrote; from a URL, or a Blob with no name, it's `image` and the extension. The crop is what an image
 * cropper reports, turned and flipped, counted on the image turned as its **EXIF orientation** says, as an `<img>`
 * shows it. Paints no background (→ **alpha preserved** when the source has it; WebP supports native alpha), and caps
 * the width at `maxWidth`. A URL `source` is read as an `<img>`, so its server has to allow it (CORS). Browser-only.
 */
export async function bakeCroppedImage(source: Blob | string, crop: CropRect, options?: BakeOptions): Promise<File> {
	const { width, height } = computeOutputSize(crop.width, crop.height, options?.maxWidth ?? 2048);
	if (width === 0 || height === 0) throw new Error("Invalid crop region");

	const settings: CropSettings = {
		type: `image/${options?.outputFormat ?? "webp"}`,
		quality: options?.quality ?? 0.82,
		width,
		height,
		shape: options?.shape,
	};
	if (typeof source !== "string" && isVector(source)) return cropVector(source, crop, settings);
	return cropImage(source, crop, settings);
}
