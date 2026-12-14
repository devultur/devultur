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

// The image turned as its EXIF says, which is how an `<img>` shows it, and what the crop counts from. An engine that
// doesn't know the option turns it on its own, as every engine's default now does.
async function decode(source: Blob): Promise<ImageBitmap> {
	try {
		return await createImageBitmap(source, { imageOrientation: "from-image" });
	} catch (error) {
		if (!(error instanceof TypeError)) throw error;
		return createImageBitmap(source);
	}
}

const baseNameOf = (source: Blob | string) => {
	if (typeof source === "string") return "image";
	const name = source instanceof File ? source.name.replace(/\.[^.]*$/, "") : "";
	return name || "image";
};

/**
 * Bakes an image's crop into a new `File` (destructive bake), named after the source with the extension of what the
 * browser wrote. The crop is what an image cropper reports, turned and flipped. Applies the **EXIF orientation**,
 * paints no background (→ **alpha preserved** when the source has it; WebP supports native alpha), and caps the width
 * at `maxWidth`. A URL `source` is read as an `<img>`, so its server has to allow it (CORS). Browser-only.
 */
export async function bakeCroppedImage(source: Blob | string, crop: CropRect, options?: BakeOptions): Promise<File> {
	const { width, height } = computeOutputSize(crop.width, crop.height, options?.maxWidth ?? 2048);
	if (width === 0 || height === 0) throw new Error("Invalid crop region");

	const image = typeof source === "string" ? source : await decode(source);
	try {
		const baked = await cropImage(image, crop, {
			type: `image/${options?.outputFormat ?? "webp"}`,
			quality: options?.quality ?? 0.82,
			width,
			height,
			shape: options?.shape,
		});
		const extension = baked.name.slice(baked.name.lastIndexOf("."));
		return new File([baked], `${baseNameOf(source)}${extension}`, { type: baked.type });
	} finally {
		if (typeof image !== "string") image.close();
	}
}
