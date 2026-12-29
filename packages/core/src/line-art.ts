// A page to color, in pieces: a photo of a drawing becomes flat lines and the areas they enclose, ready to paint one by
// one. No model and no dependency: in line art, the ink already says where each piece ends.
import { connectedAreas, deepestPoints, drawLine, fillPolygon, spreadLabels } from "./line-art-areas";
import { findFrame, hullOf } from "./line-art-frame";
import { closeGaps } from "./line-art-gaps";
import {
	blur,
	evenLight,
	flatten,
	newPlane,
	type PixelImage,
	type Plane,
	type Point,
	type Turn,
	toGray,
	turn,
	turnPoint,
} from "./line-art-image";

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
export type { PixelImage, Point, Turn } from "./line-art-image";
export { numberPieces } from "./line-art-numbers";
export { type ElementColors, paintLineArt } from "./line-art-paint";

export interface LineArtPiece {
	/** What `LineArt.map` has in its pixels. Counted from 1. */
	id: number;
	/** In pixels, with the ink around it up to the middle of the line. */
	area: number;
	/** Its deepest point: always inside, also when the piece is a ring. */
	center: Point;
	/** From `center` to the nearest edge. */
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

/** The sizes below are for a drawing of this many pixels, and grow with it. */
const REFERENCE_SIZE = 1600;
/** The paper kept around the drawing: near a book's fold, the frame can go outside its corners. */
const MARGIN = 70;
const MAX_PIECES = 65_535;

export class LineArtError extends Error {
	constructor(
		readonly code: "invalid_image" | "no_lines" | "too_many_pieces",
		message: string,
	) {
		super(message);
		this.name = "LineArtError";
	}
}

/** Reads a photo of a page to color. It takes from half a second to a few: call it in a web worker. */
export function readLineArt(image: PixelImage, options: ReadLineArtOptions = {}): LineArt {
	checkImage(image);
	const size = Math.round(Math.min(3000, Math.max(400, options.size ?? REFERENCE_SIZE)));
	const gray = toGray(image, Math.max(2000, size));
	const page = turn(gray, options.turn ?? 0);
	const corners =
		options.corners === undefined ? findFrame(page) : cornersOnPage(options.corners, image, gray, options);
	const { flat, scale } = corners ? flatPage(page, corners, size) : wholePage(image, size, options.turn ?? 0);
	const even = evenLight(flat, Math.round(12 * scale));
	const lines = linesOf(even, 25 * scale ** 2);
	const inside = corners ? closeFrame(lines, scale) : allOf(lines);
	const walls = { ...lines, data: lines.data.slice() };
	if (options.closeGaps !== false) closeGaps(walls, inside, { reach: 75 * scale, minSize: 1500 * scale ** 2 });
	const map = piecesOf(walls, inside, scale);
	return {
		width: flat.width,
		height: flat.height,
		ink: inkOf(even, inside, scale),
		map,
		pieces: describePieces(map, flat.width, flat.height),
		corners: corners && cornersOnPhoto(corners, page, image, options.turn ?? 0),
	};
}

function checkImage({ width, height, data }: PixelImage): void {
	const isWhole = Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0;
	if (isWhole && Math.min(width, height) >= 16 && data.length === width * height * 4) return;
	throw new LineArtError("invalid_image", "It needs 4 bytes per pixel, and at least 16 pixels on each side");
}

/** The corners the app gave, on the smaller and turned page. */
function cornersOnPage(
	corners: readonly Point[] | null,
	image: PixelImage,
	gray: Plane,
	options: ReadLineArtOptions,
): Point[] | null {
	if (!corners) return null;
	if (corners.length !== 4) throw new RangeError("A page has 4 corners");
	const onPage = corners.map(({ x, y }) =>
		turnPoint({ x: (x * gray.width) / image.width, y: (y * gray.height) / image.height }, gray, options.turn ?? 0),
	);
	return inOrder(onPage);
}

function cornersOnPhoto(corners: readonly Point[], page: Plane, image: PixelImage, degrees: Turn): Point[] {
	const back = ((360 - degrees) % 360) as Turn;
	const isOnSide = degrees === 90 || degrees === 270;
	const scale = image.width / (isOnSide ? page.height : page.width);
	return corners.map((corner) => {
		const { x, y } = turnPoint(corner, page, back);
		return { x: Math.round(x * scale), y: Math.round(y * scale) };
	});
}

/** From the top left and clockwise. */
function inOrder(corners: readonly Point[]): Point[] {
	const middle = {
		x: corners.reduce((sum, { x }) => sum + x, 0) / 4,
		y: corners.reduce((sum, { y }) => sum + y, 0) / 4,
	};
	const angle = ({ x, y }: Point) => Math.atan2(y - middle.y, x - middle.x);
	const clockwise = [...corners].sort((left, right) => angle(left) - angle(right));
	const first = clockwise.reduce((best, { x, y }, index) => {
		const { x: bestX, y: bestY } = clockwise[best]!;
		return x + y < bestX + bestY ? index : best;
	}, 0);
	return [...clockwise.slice(first), ...clockwise.slice(0, first)];
}

function flatPage(page: Plane, corners: readonly Point[], size: number) {
	const [a, b, c, d] = corners as [Point, Point, Point, Point];
	const length = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y);
	const across = length(a, b) + length(d, c);
	const down = length(a, d) + length(b, c);
	const scale = size / REFERENCE_SIZE;
	const width = Math.max(16, Math.round((size * across) / Math.max(across, down)));
	const height = Math.max(16, Math.round((size * down) / Math.max(across, down)));
	return { flat: flatten(page, corners, { width, height, margin: MARGIN * scale }), scale };
}

/** Without corners the photo is only made smaller. A small drawing isn't enlarged: the sizes adapt to it instead. */
function wholePage(image: PixelImage, size: number, degrees: Turn) {
	const flat = turn(toGray(image, size), degrees);
	return { flat, scale: Math.max(flat.width, flat.height) / REFERENCE_SIZE };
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

/** Closes the drawing with its own outline, which a book's fold can hide, and gives what is inside. Changes `lines`. */
function closeFrame(lines: Plane, scale: number): Plane {
	const found = connectedAreas(lines, true);
	const main = found.areas.reduce((best, area, label) => (area.size > found.areas[best]!.size ? label : best), 0);
	const outline = hullOf(found, main, lines.width);
	const inside = fillPolygon(outline, lines.width, lines.height);
	// Between corners that the app gave there may be no frame, only things here and there.
	if (inside.data.reduce((sum, value) => sum + value, 0) < inside.data.length * 0.6) return allOf(lines);
	outline.forEach((point, index) => {
		drawLine(lines, point, outline[(index + 1) % outline.length]!, Math.max(1, Math.round(2 * scale)));
	});
	return inside;
}

function allOf({ width, height }: Plane): Plane {
	const all = newPlane(width, height);
	all.data.fill(1);
	return all;
}

/** The areas between the lines. The hole of a letter is too small to be one, and stays with what's around it. */
function piecesOf(walls: Plane, inside: Plane, scale: number): Uint16Array {
	const { width, height } = walls;
	const open = newPlane(width, height);
	for (let at = 0; at < open.data.length; at++) open.data[at] = inside.data[at] && !walls.data[at] ? 1 : 0;
	const { labels, areas } = connectedAreas(open, false);
	const outside = sliversOf(labels, areas.length, inside, scale);
	const isKept = areas.map(({ size }, label) => outside.has(label) || size >= 150 * scale ** 2);
	for (let at = 0; at < labels.length; at++) if (!isKept[labels[at]!]) labels[at] = 0;
	// The slivers are still there: what's next to them isn't of the drawing either.
	spreadLabels(labels, inside);
	let count = 0;
	const ids = areas.map((_, label) => (label > 0 && isKept[label] && !outside.has(label) ? ++count : 0));
	if (count > MAX_PIECES) throw new LineArtError("too_many_pieces", "This isn't line art: it has too many areas");
	if (count === 0) throw new LineArtError("no_lines", "The lines don't enclose anything");
	return Uint16Array.from(labels, (label) => ids[label]!);
}

/** What is left between a frame that isn't straight and its outline: thin, and next to the outside. */
function sliversOf(labels: Int32Array, count: number, inside: Plane, scale: number): Set<number> {
	const { width, height, data } = inside;
	const deepest = deepestPoints(labels, width, height, count - 1);
	const reach = Math.round(4 * scale) + 1;
	const slivers = new Set<number>();
	for (let at = 0; at < labels.length; at++) {
		const label = labels[at]!;
		if (!label || slivers.has(label) || deepest[label]!.depth > 5 * scale) continue;
		const isNextToOutside = [at - reach, at + reach, at - reach * width, at + reach * width].some(
			(next) => next >= 0 && next < data.length && !data[next],
		);
		if (isNextToOutside) slivers.add(label);
	}
	return slivers;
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

function describePieces(map: Uint16Array, width: number, height: number): LineArtPiece[] {
	const count = map.reduce((most, id) => Math.max(most, id), 0);
	const labels = Int32Array.from(map);
	const areas = new Uint32Array(count + 1);
	const borders = Array.from({ length: count + 1 }, () => new Map<number, number>());
	const meet = (one: number, other: number) => {
		if (one === other || !one || !other) return;
		borders[one]!.set(other, (borders[one]!.get(other) ?? 0) + 1);
		borders[other]!.set(one, (borders[other]!.get(one) ?? 0) + 1);
	};
	for (let at = 0; at < map.length; at++) {
		areas[map[at]!]!++;
		if ((at + 1) % width) meet(map[at]!, map[at + 1]!);
		if (at + width < map.length) meet(map[at]!, map[at + width]!);
	}
	// Two pieces that only touch where three lines cross aren't side by side.
	const minBorder = Math.max(width, height) / 130;
	return deepestPoints(labels, width, height, count).flatMap(({ x, y, depth }, id) => {
		if (!areas[id] || id === 0) return [];
		const neighbors = [...borders[id]!].filter(([, length]) => length >= minBorder).map(([other]) => other);
		return [{ id, area: areas[id]!, center: { x, y }, radius: depth, neighbors: neighbors.sort((a, b) => a - b) }];
	});
}

/** The piece at a pixel, or `null` outside the drawing. */
export function pieceAt(art: LineArt, x: number, y: number): LineArtPiece | null {
	const column = Math.floor(x);
	const row = Math.floor(y);
	if (!(column >= 0 && row >= 0 && column < art.width && row < art.height)) return null;
	const id = art.map[row * art.width + column];
	return art.pieces.find((piece) => piece.id === id) ?? null;
}

/**
 * Cuts a piece along a path, for two things whose line was left open. The path has to cross the whole piece: it's the
 * same art if it doesn't. The largest part keeps the id, and the others get new ones.
 */
export function splitPiece(art: LineArt, id: number, path: readonly Point[]): LineArt {
	const { width, height } = art;
	const piece = newPlane(width, height);
	const cut = newPlane(width, height);
	path.slice(1).forEach((point, index) => {
		drawLine(cut, path[index]!, point, 1);
	});
	for (let at = 0; at < art.map.length; at++) if (art.map[at] === id) piece.data[at] = 1;
	const open = newPlane(width, height);
	for (let at = 0; at < open.data.length; at++) open.data[at] = piece.data[at] && !cut.data[at] ? 1 : 0;
	const { labels, areas } = connectedAreas(open, false);
	// A crumb left by a wavy path isn't a part.
	const minSize = Math.max(8, (150 * Math.max(width, height) ** 2) / REFERENCE_SIZE ** 2 / 2);
	const parts = areas.flatMap(({ size }, label) => (label > 0 && size >= minSize ? [{ size, label }] : []));
	if (parts.length < 2) return art;
	const newest = art.pieces.reduce((most, other) => Math.max(most, other.id), 0);
	if (newest + parts.length > MAX_PIECES) throw new LineArtError("too_many_pieces", "It has too many pieces");
	const ids = new Map(
		parts.sort((left, right) => right.size - left.size).map(({ label }, index) => [label, index ? newest + index : id]),
	);
	const next = labels.map((label) => ids.get(label) ?? 0);
	spreadLabels(next, piece);
	const map = art.map.map((other, at) => next[at] || other);
	return { ...art, map, pieces: describePieces(map, width, height) };
}
