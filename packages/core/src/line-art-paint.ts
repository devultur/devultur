// The drawing with its colors, under its own lines.

import type { LineArt } from "./line-art";
import { hexToRgb, type Ink } from "./line-art-colors";
import type { ArtElement } from "./line-art-elements";
import type { PixelImage } from "./line-art-image";

/** For each element, by its id: a color like `#d4bda5`, or an ink of `suggestColors`. */
export type ElementColors = Readonly<Record<string, string | Pick<Ink, "hex"> | undefined>>;
/** Pixels that go straight to a canvas: `new ImageData(image.data, image.width)`. */
export interface PaintedImage extends PixelImage {
	data: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * Paints each element and draws the lines on top. What has no color is white, and what's outside the drawing is
 * transparent.
 */
export function paintLineArt(
	art: Pick<LineArt, "width" | "height" | "ink" | "map">,
	elements: readonly ArtElement[],
	colors: ElementColors,
): PaintedImage {
	const palette = new Uint8Array(65_536 * 3).fill(255);
	for (const { id, pieces } of elements) {
		const color = Object.hasOwn(colors, id) ? colors[id] : undefined;
		if (color === undefined) continue;
		const rgb = hexToRgb(typeof color === "string" ? color : color.hex);
		for (const piece of pieces) palette.set(rgb, piece * 3);
	}
	const data = new Uint8ClampedArray(art.width * art.height * 4);
	for (let at = 0; at < art.map.length; at++) {
		const piece = art.map[at]!;
		const ink = art.ink[at]!;
		if (!piece) {
			data[at * 4 + 3] = ink;
			continue;
		}
		const light = (255 - ink) / 255;
		for (let channel = 0; channel < 3; channel++) data[at * 4 + channel] = palette[piece * 3 + channel]! * light;
		data[at * 4 + 3] = 255;
	}
	return { width: art.width, height: art.height, data };
}
