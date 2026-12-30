// A page to color, in pieces: a photo of a drawing becomes flat lines and the areas they enclose, ready to paint one by
// one. No model and no dependency: in line art, the ink already says where each piece ends.
import { type Areas, connectedAreas, deepestPoints, drawLine, fillPolygon } from "./line-art-areas";
import { LineArtError } from "./line-art-error";
import { findFrame, hullOf } from "./line-art-frame";
import { closeGaps } from "./line-art-gaps";
import {
	blur,
	evenLight,
	newPlane,
	type PixelImage,
	type Plane,
	type Point,
	type Turn,
	toGray,
	turn,
} from "./line-art-image";
import { cornersOnPage, cornersOnPhoto, flatPage, REFERENCE_SIZE } from "./line-art-page";
import { describePieces, piecesOf } from "./line-art-pieces";

export {
	type ColorHarmony,
	type Ink,
	type SuggestColorsOptions,
	suggestColors,
} from "./line-art-colors";
export {
	type ArtElement,
	elementAt,
	elementsOf,
	groupingPrompt,
	joinElements,
	readGroups,
} from "./line-art-elements";
export { LineArtError } from "./line-art-error";
export type { PixelImage, Point, Turn } from "./line-art-image";
export { numberPieces } from "./line-art-numbers";
export { type ElementColors, type PaintedImage, paintLineArt } from "./line-art-paint";
export { pieceAt, splitPiece } from "./line-art-pieces";

export interface LineArtPiece {
	/** What `LineArt.map` has in its pixels. Counted from 1. */
	id: number;
	/** In pixels, with the ink around it up to the middle of the line. */
	area: number;
	/** The deepest point of its paper: always inside, also when the piece is a ring, and never on a line. */
	center: Point;
	/** From `center` to the nearest line. */
	radius: number;
	/** The pieces on the other side of its lines. */
	neighbors: number[];
}
/** Plain data: it can go to a web worker with `postMessage`, or be kept in IndexedDB. */
export interface LineArt {
	width: number;
	height: number;
	/** How dark the lines are at each pixel: 0 is paper, 255 is ink. */
	ink: Uint8Array;
	/** The piece at each pixel. The ones under a line belong to the nearest piece, and 0 is outside the drawing. */
	map: Uint16Array;
	pieces: LineArtPiece[];
	/** The paper around the drawing, in pixels: its corners are this far from the ones of the image. 0 without corners. */
	margin: number;
	/** The corners that were made square, in pixels of the photo, or `null` if it was read as it is. */
	corners: Point[] | null;
}
export interface ReadLineArtOptions {
	/** Turns the photo clockwise first. A photo from above often comes on its side. */
	turn?: Turn;
	/**
	 * The four corners of the drawing, in pixels of the photo as given and in any order. Without them, it looks for the
	 * frame that many pages have. `null` reads the photo as it is: use it for a scan or an exported drawing.
	 */
	corners?: readonly Point[] | null;
	/** The longest side of the result, from 400 to 3000. 1600 by default. */
	size?: number;
	/** Goes on with the lines that stop before they reach another. True by default. */
	closeGaps?: boolean;
}

/** Reads a photo of a page to color. It takes from half a second to a few: call it in a web worker. */
export function readLineArt(image: PixelImage, options: ReadLineArtOptions = {}): LineArt {
	checkImage(image);
	const size = Math.round(Math.min(3000, Math.max(400, options.size ?? REFERENCE_SIZE)));
	const gray = toGray(image, Math.max(2000, size));
	const degrees = turnOf(options.turn ?? 0);
	const page = turn(gray, degrees);
	const given = options.corners && cornersOnPage(options.corners, image, gray, degrees);
	const corners =
		given === undefined ? findFrame(page, turn(toGray(image, Math.max(2000, size), Math.min), degrees)) : given;
	const { flat, scale, margin } = corners ? flatPage(page, corners, size) : wholePage(image, size, degrees);
	const even = evenLight(flat, Math.round(12 * scale));
	const lines = linesOf(even, 25 * scale ** 2);
	const inside = corners ? closeFrame(lines, scale, margin) : allOf(lines);
	const walls = { ...lines, data: lines.data.slice() };
	if (options.closeGaps !== false) closeGaps(walls, inside, { reach: 75 * scale, minSize: 1500 * scale ** 2, scale });
	const map = piecesOf(walls, inside, scale);
	const ink = inkOf(even, inside, scale);
	return {
		width: flat.width,
		height: flat.height,
		ink,
		map,
		pieces: describePieces(map, ink, flat.width, flat.height),
		margin,
		corners: corners && cornersOnPhoto(corners, page, image, degrees),
	};
}

function checkImage({ width, height, data }: PixelImage): void {
	const isWhole = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0;
	if (isWhole && Math.min(width, height) >= 16 && data.length === width * height * 4) return;
	throw new LineArtError("invalid_image", "It needs 4 bytes per pixel, and at least 16 pixels on each side");
}

/** The same turn from 0 to 270: a photo's data can say -90. */
function turnOf(degrees: number): Turn {
	const turned = ((degrees % 360) + 360) % 360;
	if (turned === 0 || turned === 90 || turned === 180 || turned === 270) return turned;
	throw new RangeError(`A photo turns 0, 90, 180 or 270 degrees, not ${degrees}`);
}

/** Without corners the photo is only made smaller. A small drawing isn't enlarged: the sizes adapt to it instead. */
function wholePage(image: PixelImage, size: number, degrees: Turn) {
	const flat = turn(toGray(image, size), degrees);
	return { flat, scale: Math.max(flat.width, flat.height) / REFERENCE_SIZE, margin: 0 };
}

/** Where there's a line, without the specks. */
function linesOf(even: Plane, minSize: number): Plane {
	const lines = newPlane(even.width, even.height);
	for (let at = 0; at < lines.data.length; at++) lines.data[at] = even.data[at]! < 150 ? 1 : 0;
	const { labels, areas } = connectedAreas(lines, true);
	for (let at = 0; at < labels.length; at++) if (areas[labels[at]!]!.size < minSize) lines.data[at] = 0;
	if (!lines.data.includes(1)) throw new LineArtError("no_lines", "There are no lines in this image");
	return lines;
}

/**
 * What is inside the drawing: its frame, or everything between the corners when it has none. A book's fold can hide a
 * part of the frame: its outline is drawn then. Changes `lines`.
 */
function closeFrame(lines: Plane, scale: number, margin: number): Plane {
	const { width, height } = lines;
	// A bit in from the corners, which are at the outer edge of the frame's line: past it there's a strip of paper.
	const edge = margin + Math.round(3 * scale);
	const between = fillPolygon(
		[
			{ x: edge, y: edge },
			{ x: width - edge, y: edge },
			{ x: width - edge, y: height - edge },
			{ x: edge, y: height - edge },
		],
		width,
		height,
	);
	const found = connectedAreas(lines, true);
	// The edge of the paper or of the table goes around it too, but reaches the end of the image.
	const near = margin + Math.max(4, 0.04 * Math.max(width, height));
	const frame = found.areas.findIndex(
		({ size, left, top, right, bottom }) =>
			size > 0 &&
			Math.min(left, top, width - 1 - right, height - 1 - bottom) > 1 &&
			Math.max(left, top, width - 1 - right, height - 1 - bottom) < near,
	);
	if (frame < 0) return between;
	const outline = hullOf(found, frame, width);
	const inside = fillPolygon(outline, width, height);
	// A drawing can reach the four sides without a frame: nothing between the corners is lost then.
	const isWide = (_size: number, _edge: number, depth: number) => depth > 40 * scale;
	const isFrame = shareInside(between, inside) >= 0.95 && !partsOutOf(inside, between, isWide).data.includes(1);
	if (!isFrame) return between;
	// Between a frame and its outline there's paper where the frame isn't straight, or next to what sticks out of it. A
	// part of the drawing that an opening leaves out goes in much farther than the opening is wide.
	const drawn = insideOf(found, frame, lines);
	const goesIn = (size: number, edge: number) => size > 0.6 * edge ** 2 || size > 40 * scale * edge;
	const open = partsOutOf(drawn, inside, goesIn);
	if (!open.data.includes(1)) return drawn;
	outline.forEach((point, index) => {
		drawLine(lines, point, outline[(index + 1) % outline.length]!, Math.max(1, Math.round(2 * scale)));
	});
	return { ...drawn, data: drawn.data.map((value, at) => value | open.data[at]!) };
}

/** The parts of `whole` that a mask leaves out, by their size, how much of the edge of `whole` they take, and their depth. */
function partsOutOf(mask: Plane, whole: Plane, isKept: (size: number, edge: number, depth: number) => boolean): Plane {
	const { width, height } = whole;
	const rest = newPlane(width, height);
	for (let at = 0; at < rest.data.length; at++) rest.data[at] = whole.data[at] && !mask.data[at] ? 1 : 0;
	const { labels, areas } = connectedAreas(rest, false);
	if (areas.length === 1) return rest;
	const deepest = deepestPoints(labels, width, height, areas.length - 1);
	const edges = new Uint32Array(areas.length);
	for (let at = 0; at < labels.length; at++) {
		if (!labels[at]) continue;
		if ([-1, 1, -width, width].some((step) => !whole.data[at + step])) edges[labels[at]!]!++;
	}
	const kept = areas.map(({ size }, label) => label > 0 && isKept(size, edges[label]!, deepest[label]!.depth));
	for (let at = 0; at < rest.data.length; at++) rest.data[at] = kept[labels[at]!] ? 1 : 0;
	return rest;
}

/** What an area of ink keeps apart from the edge of the image, with its own ink. */
function insideOf({ labels }: Areas, label: number, { width, height }: Plane): Plane {
	const rest = newPlane(width, height);
	for (let at = 0; at < labels.length; at++) rest.data[at] = labels[at] === label ? 0 : 1;
	const outside = connectedAreas(rest, false).labels;
	const inside = newPlane(width, height);
	for (let at = 0; at < labels.length; at++) inside.data[at] = outside[at] === outside[0] ? 0 : 1;
	return inside;
}

/** How much of a mask is in another. */
function shareInside(mask: Plane, other: Plane): number {
	let all = 0;
	let both = 0;
	for (let at = 0; at < mask.data.length; at++) {
		all += mask.data[at]!;
		both += mask.data[at]! & other.data[at]!;
	}
	return both / Math.max(1, all);
}

function allOf({ width, height }: Plane): Plane {
	const all = newPlane(width, height);
	all.data.fill(1);
	return all;
}

/** Clean lines: the gray of a shadow, or of what shows through from the other side, isn't ink. */
function inkOf(even: Plane, inside: Plane, scale: number): Uint8Array {
	const ink = new Uint8Array(even.data.length);
	const nearby = blur(inside, Math.max(1, Math.round(4 * scale)));
	for (let at = 0; at < ink.length; at++) {
		if (!inside.data[at] && !nearby.data[at]) continue;
		ink[at] = Math.round(255 * Math.min(1, Math.max(0, (185 - even.data[at]!) / 100)));
	}
	return ink;
}
