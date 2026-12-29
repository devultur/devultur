// The ink of a page, and the frame around its drawing.
import { type Area, type Areas, connectedAreas, fillPolygon } from "./line-art-areas";
import { blur, lightest, newPlane, type Plane, type Point } from "./line-art-image";
import { inOrder } from "./line-art-page";

/** The pixels darker than what's around them. */
export function inkOfPhoto(gray: Plane): Plane {
	const radius = Math.round(Math.max(gray.width, gray.height) / 100);
	const soft = blur(gray, 1);
	const around = blur(soft, Math.max(4, radius));
	const ink = newPlane(gray.width, gray.height);
	for (let at = 0; at < ink.data.length; at++) ink.data[at] = soft.data[at]! < around.data[at]! - 22 ? 1 : 0;
	return ink;
}

/** The corners of the convex outline of some points, in order. */
export function convexHull(points: readonly Point[]): Point[] {
	const sorted = [...points].sort((left, right) => left.x - right.x || left.y - right.y);
	const half = (ordered: readonly Point[]) => {
		const side: Point[] = [];
		for (const point of ordered) {
			while (side.length > 1 && !isLeftTurn(side[side.length - 2]!, side[side.length - 1]!, point)) side.pop();
			side.push(point);
		}
		return side.slice(0, -1);
	};
	return [...half(sorted), ...half(sorted.reverse())];
}

const isLeftTurn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;

/** The outline of one connected area: its first and last pixel in each row are enough. */
export function hullOf({ labels, areas }: Areas, label: number, width: number): Point[] {
	const { left, right, top, bottom } = areas[label]!;
	const ends: Point[] = [];
	for (let y = top; y <= bottom; y++) {
		let from = left;
		while (from <= right && labels[y * width + from] !== label) from++;
		if (from > right) continue;
		let to = right;
		while (labels[y * width + to] !== label) to--;
		ends.push({ x: from, y }, { x: to, y });
	}
	return convexHull(ends);
}

const areaOf = (points: readonly Point[]) =>
	Math.abs(
		points.reduce((sum, { x, y }, index) => {
			const next = points[(index + 1) % points.length]!;
			return sum + x * next.y - next.x * y;
		}, 0) / 2,
	);

/**
 * The four corners of the frame that a page has around its drawing, from the top left and clockwise. `null` when there's
 * no frame: ink that is connected, on light paper, as wide as a good part of the photo, with four sides and with
 * nothing to color around it. `white` has the darkest channel of each pixel: orange wood is as light as paper in red,
 * and paper is the one that is light in all three.
 */
export function findFrame(gray: Plane, white: Plane = gray): Point[] | null {
	const ink = inkOfPhoto(gray);
	const found = connectedAreas(ink, true);
	const candidates = found.areas
		.map((area, label) => ({ ...area, label }))
		.slice(1)
		.sort((one, other) => boxOf(other) - boxOf(one))
		.slice(0, 8);
	const soft = blur(white, 1);
	const paper = paperOf(blur(gray, 1), 0.8);
	// Next to a sheet, a table is darker than it by more than this: what is on the table isn't on the sheet.
	const sheet = paperOf(soft, 0.92);
	for (const area of candidates) {
		if (boxOf(area) < gray.data.length * 0.15) continue;
		if (shareOnPaper(ink, found.labels, area.label, paper) < 0.8) continue;
		const hull = hullOf(found, area.label, gray.width);
		const corners = cornersOf(hull);
		// A round drawing has these four points too, but they hold much less than its outline.
		const fullness = areaOf(hull) / areaOf(corners);
		if (fullness < 0.92 || fullness > 1.1 || !isPage(corners) || isEdgeOfSheet(hull, soft, sheet)) continue;
		// With a corner out of the photo, the frame that is left has another shape.
		if (outOfPhoto(hull, corners, gray) > Math.max(gray.width, gray.height) * 0.015) continue;
		// A window or a table has four sides too, and there's more to color around it.
		if (partsAround(hull, sheet) < areaOf(hull) * 0.003) return inOrder(corners);
	}
	return null;
}

const boxOf = ({ left, right, top, bottom }: Area) => (right - left) * (bottom - top);

/**
 * How far out of the photo the farthest corner of a frame is. Its lines tell: the ends of a side can be missing, and what
 * is between them still goes to the corner.
 */
function outOfPhoto(hull: readonly Point[], corners: readonly Point[], { width, height }: Plane): number {
	const places = corners.map((corner) => hull.indexOf(corner)).sort((one, other) => one - other);
	const lines = places.map((from, index) => {
		const to = places[(index + 1) % places.length]!;
		const side = from < to ? hull.slice(from, to + 1) : [...hull.slice(from), ...hull.slice(0, to + 1)];
		return [alongPath(side, 0.4), alongPath(side, 0.6)] as const;
	});
	const met = lines.map((line, index) => crossing(line, lines[(index + 1) % lines.length]!));
	return Math.max(...met.map(({ x, y }) => Math.max(-x, -y, x - width, y - height)));
}

/** The point at a part of the length of a path, from 0 to 1. */
function alongPath(path: readonly Point[], part: number): Point {
	const lengths = path.slice(1).map((to, index) => Math.hypot(to.x - path[index]!.x, to.y - path[index]!.y));
	let left = lengths.reduce((sum, length) => sum + length, 0) * part;
	const index = lengths.findIndex((length) => {
		if (left <= length) return true;
		left -= length;
		return false;
	});
	const [from, to] = [path[Math.max(0, index)]!, path[index + 1]!];
	const share = left / (lengths[index] || 1);
	return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

function crossing([a, b]: readonly [Point, Point], [c, d]: readonly [Point, Point]): Point {
	const bend = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
	const part = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / bend;
	return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
}

/** The pixels almost as light as the lightest ones near them, on a photo that a shadow can cross. */
function paperOf(soft: Plane, share: number): Plane {
	const light = lightest(soft, Math.round(Math.max(soft.width, soft.height) / 40));
	const paper = newPlane(soft.width, soft.height);
	for (let at = 0; at < paper.data.length; at++) paper.data[at] = soft.data[at]! > light.data[at]! * share ? 1 : 0;
	return paper;
}

/** How much of what's next to an area of ink is paper. The edge of a table or of a book has it on one side only. */
function shareOnPaper(ink: Plane, labels: Int32Array, label: number, paper: Plane): number {
	let near = 0;
	let onPaper = 0;
	for (let at = 0; at < labels.length; at++) {
		if (labels[at] !== label) continue;
		for (const step of [-1, 1, -ink.width, ink.width]) {
			// The pixels that touch a line are half ink: the paper starts after them.
			const next = at + step * 4;
			if (ink.data[at + step] || next < 0 || next >= labels.length || ink.data[next]) continue;
			near++;
			onPaper += paper.data[next]!;
		}
	}
	return near ? onPaper / near : 0;
}

/** A page seen from above: no side is a point, like the top of a triangle, nor half of the one across. */
function isPage(corners: readonly Point[]): boolean {
	const sides = corners.map(({ x, y }, index) => {
		const next = corners[(index + 1) % 4]!;
		return Math.hypot(next.x - x, next.y - y);
	}) as [number, number, number, number];
	const [top, right, bottom, left] = sides;
	const isAlike = (one: number, other: number) => Math.min(one, other) > Math.max(one, other) * 0.5;
	return Math.min(...sides) > Math.max(...sides) * 0.1 && isAlike(top, bottom) && isAlike(right, left);
}

/** The shadow of a sheet on a light desk goes around it like a frame, but the desk isn't as light as the sheet. */
function isEdgeOfSheet(outline: readonly Point[], soft: Plane, sheet: Plane): boolean {
	let within = 0;
	let beyond = 0;
	outline.forEach((from, index) => {
		const to = outline[(index + 1) % outline.length]!;
		const length = Math.hypot(to.x - from.x, to.y - from.y);
		const out = { x: (to.y - from.y) / length, y: (from.x - to.x) / length };
		for (let step = 0; step < length; step += 4) {
			const at = (reach: number) => {
				const x = Math.round(from.x + ((to.x - from.x) * step) / length + out.x * reach);
				const y = Math.round(from.y + ((to.y - from.y) * step) / length + out.y * reach);
				return x >= 0 && y >= 0 && x < soft.width && y < soft.height ? y * soft.width + x : -1;
			};
			const [inner, outer] = [at(-14), at(10)];
			if (inner < 0 || outer < 0 || !sheet.data[inner] || !sheet.data[outer]) continue;
			within += soft.data[inner]!;
			beyond += soft.data[outer]!;
		}
	});
	return beyond < within * 0.975;
}

/** The pixels to color around an outline, on the same sheet: closed parts, and not words, a shadow or a table. */
function partsAround(outline: readonly Point[], sheet: Plane): number {
	const { width, height } = sheet;
	const inside = fillPolygon(outline, width, height);
	const rest = newPlane(width, height);
	for (let at = 0; at < rest.data.length; at++) rest.data[at] = sheet.data[at] && !inside.data[at] ? 1 : 0;
	const { labels, areas } = connectedAreas(rest, false);
	const reach = Math.max(16, Math.round(Math.max(width, height) / 125));
	const steps = [-reach, reach, -reach * width, reach * width];
	const beside = new Uint32Array(areas.length);
	for (let at = 0; at < labels.length; at++) {
		if (labels[at] && steps.some((step) => inside.data[at + step])) beside[labels[at]!]!++;
	}
	const around = beside.reduce((most, count, label) => (count > beside[most]! ? label : most), 0);
	if (!around) return 0;
	// Across a line from the paper around the outline.
	const facing = new Uint32Array(areas.length);
	for (let at = 0; at < labels.length; at++) {
		if (labels[at] && labels[at] !== around && steps.some((step) => labels[at + step] === around))
			facing[labels[at]!]!++;
	}
	return areas.reduce((sum, { size, left, top, right, bottom }, label) => {
		const isWhole = left > 0 && top > 0 && right < width - 1 && bottom < height - 1;
		return isWhole && size > labels.length * 0.0003 && facing[label]! > size * 0.02 ? sum + size : sum;
	}, 0);
}

function cornersOf(points: readonly Point[]): Point[] {
	const farthest = (across: number, down: number) =>
		points.reduce((best, point) =>
			point.x * across + point.y * down > best.x * across + best.y * down ? point : best,
		);
	return [farthest(-1, -1), farthest(1, -1), farthest(1, 1), farthest(-1, 1)];
}
