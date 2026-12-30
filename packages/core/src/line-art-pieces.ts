// The pieces of a drawing: the areas between its lines, what is known about each, and how a person cuts one.
import type { LineArt, LineArtPiece } from "./line-art";
import { connectedAreas, deepestPoints, drawLine, spreadLabels } from "./line-art-areas";
import { LineArtError } from "./line-art-error";
import { newPlane, type Plane, type Point } from "./line-art-image";
import { REFERENCE_SIZE } from "./line-art-page";

/** The busiest pages have around a thousand. More than this is a texture. */
const MAX_PIECES = 4000;
/** From this darkness, `LineArt.ink` is a line and not the shade next to it. */
const LINE_INK = 90;

/** The areas between the lines. The hole of a letter is too small to be one, and stays with what's around it. */
export function piecesOf(walls: Plane, inside: Plane, scale: number): Uint16Array {
	const { width, height } = walls;
	const open = newPlane(width, height);
	for (let at = 0; at < open.data.length; at++) open.data[at] = inside.data[at] && !walls.data[at] ? 1 : 0;
	const { labels, areas } = connectedAreas(open, false);
	const isKept = areas.map(({ size }) => size >= 150 * scale ** 2);
	for (let at = 0; at < labels.length; at++) if (!isKept[labels[at]!]) labels[at] = 0;
	spreadLabels(labels, inside);
	let count = 0;
	const ids = areas.map((_, label) => (label > 0 && isKept[label] ? ++count : 0));
	if (count > MAX_PIECES) throw new LineArtError("too_many_pieces", "This isn't line art: it has too many areas");
	if (count === 0) throw new LineArtError("no_lines", "The lines don't enclose anything");
	// A loop: `from` with a function takes twenty times longer on a whole page.
	const map = new Uint16Array(labels.length);
	for (let at = 0; at < map.length; at++) map[at] = ids[labels[at]!]!;
	return map;
}

export function describePieces(map: Uint16Array, ink: Uint8Array, width: number, height: number): LineArtPiece[] {
	const count = map.reduce((most, id) => Math.max(most, id), 0);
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
	// A number or a dot goes on paper: next to a black cat, the deepest point of a wall can be the cat.
	const paper = new Int32Array(map.length);
	for (let at = 0; at < paper.length; at++) paper[at] = ink[at]! < LINE_INK ? map[at]! : 0;
	return deepestPoints(paper, width, height, count).flatMap(({ x, y, depth }, id) => {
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
 * Cuts a piece along a path, for two things whose line was left open. The path can go across the whole piece, or only
 * from one line to the next: it's the same art if it leaves nothing apart. The largest part keeps the id, and the others
 * get new ones.
 */
export function splitPiece(art: LineArt, id: number, path: readonly Point[]): LineArt {
	const { width, height } = art;
	if (!art.pieces.some((piece) => piece.id === id)) return art;
	if (!path.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) return art;
	const piece = newPlane(width, height);
	const paper = newPlane(width, height);
	for (let at = 0; at < art.map.length; at++) {
		if (art.map[at] !== id) continue;
		piece.data[at] = 1;
		paper.data[at] = art.ink[at]! < LINE_INK ? 1 : 0;
	}
	// The holes of its letters were already apart, and aren't something that the path cut.
	const whole = connectedAreas(paper, false);
	const main = whole.areas.reduce((best, { size }, label) => (size > whole.areas[best]!.size ? label : best), 0);
	const open = newPlane(width, height);
	for (let at = 0; at < open.data.length; at++) open.data[at] = main && whole.labels[at] === main ? 1 : 0;
	const cut = drawPath(path, width, height);
	for (let at = 0; at < open.data.length; at++) if (cut.data[at]) open.data[at] = 0;
	const { labels, areas } = connectedAreas(open, false);
	// What a wavy path leaves next to a line is thin, and isn't a part. In a thin piece, the parts are thin too.
	const scale = Math.max(width, height) / REFERENCE_SIZE;
	const depthOf = deepestPoints(labels, width, height, areas.length - 1);
	const minDepth = Math.min(5 * scale, Math.max(...depthOf.map(({ depth }) => depth)) / 2);
	const isPart = areas.map(
		({ size }, label) => label > 0 && size >= Math.max(8, 75 * scale ** 2) && depthOf[label]!.depth > minDepth,
	);
	const parts = isPart.flatMap((is, label) => (is ? [label] : []));
	if (parts.length < 2) return art;
	const newest = art.pieces.reduce((most, other) => Math.max(most, other.id), 0);
	if (newest + parts.length > MAX_PIECES) throw new LineArtError("too_many_pieces", "It has too many pieces");
	const next = labels.map((label) => (isPart[label] ? label : 0));
	spreadLabels(next, piece);
	const sizes = new Uint32Array(areas.length);
	for (const label of next) sizes[label]!++;
	const ids = new Uint16Array(areas.length);
	parts
		.sort((one, other) => sizes[other]! - sizes[one]!)
		.forEach((label, index) => {
			ids[label] = index ? newest + index : id;
		});
	const map = art.map.map((other, at) => ids[next[at]!] || other);
	return { ...art, map, pieces: describePieces(map, art.ink, width, height) };
}

function drawPath(path: readonly Point[], width: number, height: number): Plane {
	const drawn = newPlane(width, height);
	path.slice(1).forEach((point, index) => {
		const line = nearImage(path[index]!, point, width, height);
		if (line) drawLine(drawn, ...line, 1);
	});
	return drawn;
}

/** The part of a line that is next to the image. A finger can leave it, and a million pixels would take forever. */
function nearImage(from: Point, to: Point, width: number, height: number): [Point, Point] | null {
	let start = 0;
	let end = 1;
	for (const [at, way, size] of [
		[from.x, to.x - from.x, width],
		[from.y, to.y - from.y, height],
	] as const) {
		if (way === 0 && (at < -2 || at > size + 2)) return null;
		if (way === 0) continue;
		const [one, other] = [(-2 - at) / way, (size + 2 - at) / way];
		start = Math.max(start, Math.min(one, other));
		end = Math.min(end, Math.max(one, other));
	}
	const along = (part: number) => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
	return start < end ? [along(start), along(end)] : null;
}
