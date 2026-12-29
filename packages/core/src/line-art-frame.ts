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
 * no frame: ink that is connected, on light paper, as wide as a good part of the photo, with four sides and with the
 * rest of the drawing inside.
 */
export function findFrame(gray: Plane): Point[] | null {
	const ink = inkOfPhoto(gray);
	const found = connectedAreas(ink, true);
	const candidates = found.areas
		.map((area, label) => ({ ...area, label }))
		.slice(1)
		.sort((one, other) => boxOf(other) - boxOf(one))
		.slice(0, 8);
	const paper = paperOf(gray);
	for (const area of candidates) {
		if (boxOf(area) < gray.data.length * 0.15) continue;
		if (shareOnPaper(ink, found.labels, area.label, paper) < 0.8) continue;
		const hull = hullOf(found, area.label, gray.width);
		const corners = cornersOf(hull);
		// A round drawing has these four points too, but they hold much less than its outline.
		const fullness = areaOf(hull) / areaOf(corners);
		if (fullness < 0.92 || fullness > 1.1) continue;
		// A window or a table has four sides too, and most of the drawing around it.
		if (shareOutside(ink, hull, paper) < 0.12) return inOrder(corners);
	}
	return null;
}

const boxOf = ({ left, right, top, bottom }: Area) => (right - left) * (bottom - top);

/** The pixels almost as light as the lightest ones near them, on a photo that a shadow can cross. */
function paperOf(gray: Plane): Plane {
	const soft = blur(gray, 1);
	const light = lightest(soft, Math.round(Math.max(gray.width, gray.height) / 40));
	const paper = newPlane(gray.width, gray.height);
	for (let at = 0; at < paper.data.length; at++) paper.data[at] = soft.data[at]! > light.data[at]! * 0.8 ? 1 : 0;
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

/** How much of the ink on paper is out of an outline. */
function shareOutside(ink: Plane, outline: readonly Point[], paper: Plane): number {
	const inside = fillPolygon(outline, ink.width, ink.height);
	const isBetweenPaper = (at: number, reach: number) => paper.data[at - reach] === 1 && paper.data[at + reach] === 1;
	let all = 0;
	let outside = 0;
	for (let at = 0; at < ink.data.length; at++) {
		if (!ink.data[at] || !(isBetweenPaper(at, 6) || isBetweenPaper(at, 6 * ink.width))) continue;
		all++;
		if (!inside.data[at]) outside++;
	}
	return outside / Math.max(1, all);
}

function cornersOf(points: readonly Point[]): Point[] {
	const farthest = (across: number, down: number) =>
		points.reduce((best, point) =>
			point.x * across + point.y * down > best.x * across + best.y * down ? point : best,
		);
	return [farthest(-1, -1), farthest(1, -1), farthest(1, 1), farthest(-1, 1)];
}
