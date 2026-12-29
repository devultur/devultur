// Lines that stop before they reach another: the edge of a table, the sauce of a pizza. A person sees two parts there,
// and the ink alone leaves them open.
import { drawLine } from "./line-art-areas";
import { blur, lightest, newPlane, type Plane, type Point } from "./line-art-image";

/** In pixels from the end of a line: nearer than this, the ink ahead can be its own. */
const OWN_LINE = 9;

type SplitCheck = (walls: Plane, from: Point, to: Point, minSize: number) => boolean;

/**
 * Goes on with each open line, in its direction, until the next one, when that closes a part of at least `minSize`
 * pixels on each side. `reach` is the longest gap. Changes `walls`, and returns the lines it added.
 */
export function closeGaps(
	walls: Plane,
	inside: Plane,
	{ reach, minSize }: { reach: number; minSize: number },
): [Point, Point][] {
	const added: [Point, Point][] = [];
	const thin = skeleton(withoutSolid(walls, Math.round(reach / 10)));
	const split = newSplitCheck(inside);
	for (const { end, direction } of openEnds(thin)) {
		// A gap of one or two pixels first. What is this near can also be the end of the line itself, which is thicker.
		const near = nextLine(walls, end, direction, 1, OWN_LINE);
		if (near && closeWith(walls, end, near, split, minSize)) {
			added.push([end, near]);
			continue;
		}
		const target = nextLine(walls, end, direction, OWN_LINE, reach);
		if (target && closeWith(walls, end, target, split, minSize)) added.push([end, target]);
	}
	return added;
}

/** The lines without what is all black: its corners aren't lines that stop, and to thin it takes long. */
function withoutSolid({ width, height, data }: Plane, radius: number): Plane {
	const full = blur({ width, height, data: data.map((value) => value * 255) }, radius);
	const solid = lightest({ width, height, data: full.data.map((value) => (value === 255 ? 1 : 0)) }, radius + 2);
	return { width, height, data: data.map((value, at) => (solid.data[at] ? 0 : value)) };
}

/** Draws a line if it leaves its two sides apart, and tells if it did. */
function closeWith(walls: Plane, from: Point, to: Point, split: SplitCheck, minSize: number): boolean {
	const left = Math.max(0, Math.min(from.x, to.x) - 1);
	const right = Math.max(from.x, to.x) + 2;
	const bottom = Math.min(walls.height - 1, Math.max(from.y, to.y) + 1);
	const before: { at: number; row: Uint8Array }[] = [];
	for (let y = Math.max(0, Math.min(from.y, to.y) - 1); y <= bottom; y++) {
		const start = y * walls.width;
		before.push({ at: start + left, row: walls.data.slice(start + left, start + Math.min(walls.width, right)) });
	}
	drawLine(walls, from, to, 1);
	if (split(walls, from, to, minSize)) return true;
	for (const { at, row } of before) walls.data.set(row, at);
	return false;
}

/** Where each open line ends, and which way it was going. */
function openEnds(thin: Plane): { end: Point; direction: Point }[] {
	const { width, height, data } = thin;
	const ends: { end: Point; direction: Point }[] = [];
	const around = (at: number) =>
		[-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1].map((step) => at + step);
	for (let y = 1; y < height - 1; y++) {
		for (let x = 1; x < width - 1; x++) {
			const start = y * width + x;
			if (!data[start] || around(start).filter((at) => data[at]).length !== 1) continue;
			const path = [start];
			while (path.length < 19) {
				const next = around(path[path.length - 1]!).find((at) => data[at] && !path.includes(at));
				if (next === undefined) break;
				path.push(next);
			}
			// Shorter than this is a bump on the side of a line.
			if (path.length < 15) continue;
			const last = path[path.length - 1]!;
			const dx = x - (last % width);
			const dy = y - Math.floor(last / width);
			const length = Math.hypot(dx, dy) || 1;
			ends.push({ end: { x, y }, direction: { x: dx / length, y: dy / length } });
		}
	}
	return ends;
}

/**
 * The nearest ink ahead, between two distances and up to 50 degrees to each side. Straight on is worth more than near.
 * The ink that starts at the line's own end doesn't count.
 */
function nextLine(walls: Plane, end: Point, direction: Point, from: number, reach: number): Point | null {
	let best: (Point & { cost: number }) | null = null;
	for (let angle = -50; angle <= 50; angle += 5) {
		const turn = (angle * Math.PI) / 180;
		const dx = direction.x * Math.cos(turn) - direction.y * Math.sin(turn);
		const dy = direction.x * Math.sin(turn) + direction.y * Math.cos(turn);
		let isOut = from > 1;
		for (let step = from; step < reach; step++) {
			const x = Math.round(end.x + dx * step);
			const y = Math.round(end.y + dy * step);
			if (x < 0 || y < 0 || x >= walls.width || y >= walls.height) break;
			const isInk = walls.data[y * walls.width + x];
			if (!isInk) isOut = true;
			if (!isInk || !isOut) continue;
			const cost = step * (1 + Math.abs(angle) / 60);
			if (!best || cost < best.cost) best = { x, y, cost };
			break;
		}
	}
	return best;
}

/**
 * Tells if a new line leaves its two sides apart. Both sides grow at once: they meet, or the smaller one runs out, so it
 * never walks the whole page to learn about a small part.
 */
function newSplitCheck(inside: Plane): SplitCheck {
	const { width, height } = inside;
	const seen = new Int32Array(width * height);
	const queues = [new Int32Array(width * height), new Int32Array(width * height)] as const;
	const steps = [-1, 1, -width, width];
	let round = 0;
	return (walls, from, to, minSize) => {
		round += 2;
		const isOpen = (at: number) => inside.data[at] === 1 && !walls.data[at];
		const seeds = sidesOf(from, to, width, height, isOpen);
		if (!seeds) return false;
		const heads = [0, 0];
		const counts = [1, 1];
		for (const side of [0, 1] as const) {
			queues[side][0] = seeds[side];
			seen[seeds[side]] = round + side;
		}
		while (heads[0]! < counts[0]! && heads[1]! < counts[1]!) {
			for (const side of [0, 1] as const) {
				if (heads[side]! >= counts[side]!) break;
				const at = queues[side][heads[side]!++]!;
				const x = at % width;
				for (const step of steps) {
					const next = at + step;
					if ((step === -1 && x === 0) || (step === 1 && x === width - 1)) continue;
					// Above and below the image there's nothing open.
					if (!isOpen(next) || seen[next] === round + side) continue;
					if (seen[next] === round + 1 - side) return false;
					seen[next] = round + side;
					queues[side][counts[side]!++] = next;
				}
			}
		}
		return Math.min(counts[0]!, counts[1]!) >= minSize;
	};
}

/** An open pixel on each side of the middle of a line. */
function sidesOf(from: Point, to: Point, width: number, height: number, isOpen: (at: number) => boolean) {
	const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
	const across = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
	const seed = (way: number, part: number) => {
		for (let step = 2; step < 9; step++) {
			const x = Math.round(from.x + (to.x - from.x) * part + across.x * step * way);
			const y = Math.round(from.y + (to.y - from.y) * part + across.y * step * way);
			if (x >= 0 && y >= 0 && x < width && y < height && isOpen(y * width + x)) return y * width + x;
		}
		return null;
	};
	// From the open end to what it reached: near either one a side can be too narrow to have a pixel.
	for (const part of [0.5, 0.65, 0.35, 0.8]) {
		const left = seed(-1, part);
		const right = seed(1, part);
		if (left !== null && right !== null) return [left, right] as const;
	}
	return null;
}

/** Lines of one pixel, by the thinning of Zhang and Suen. */
export function skeleton(mask: Plane): Plane {
	const { width, height } = mask;
	const thin = newPlane(width, height);
	let left: number[] = [];
	for (let y = 1; y < height - 1; y++) {
		for (let x = 1; x < width - 1; x++) {
			const at = y * width + x;
			if (!mask.data[at]) continue;
			thin.data[at] = 1;
			left.push(at);
		}
	}
	const { data } = thin;
	// Clockwise from the one above.
	const steps = [-width, -width + 1, 1, width + 1, width, width - 1, -1, -width - 1];
	const canGo = (at: number, isFirst: boolean) => {
		let near = 0;
		let changes = 0;
		for (let index = 0; index < 8; index++) {
			const value = data[at + steps[index]!]!;
			near += value;
			if (!value && data[at + steps[(index + 1) % 8]!]) changes++;
		}
		if (near < 2 || near > 6 || changes !== 1) return false;
		const [up, right, down, back] = [data[at - width], data[at + 1], data[at + width], data[at - 1]];
		return isFirst
			? !(up && right && down) && !(right && down && back)
			: !(up && right && back) && !(up && down && back);
	};
	for (let removed = 1; removed > 0; ) {
		removed = 0;
		for (const isFirst of [true, false]) {
			const gone = left.filter((at) => canGo(at, isFirst));
			for (const at of gone) data[at] = 0;
			removed += gone.length;
			left = left.filter((at) => data[at]);
		}
	}
	return thin;
}
