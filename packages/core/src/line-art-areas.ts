// Connected areas of a mask, and what is known about each.
import { newPlane, type Plane } from "./line-art-image";

export interface Area {
	size: number;
	left: number;
	top: number;
	right: number;
	bottom: number;
}
/** `labels` has the area of each pixel, counted from 1, and 0 where the mask is 0. `areas[0]` is that nothing. */
export interface Areas {
	labels: Int32Array;
	areas: Area[];
}

/** With `corners`, pixels that only touch at a corner are together too: a thin line stays whole, and holds what it closes. */
export function connectedAreas({ width, height, data }: Plane, corners: boolean): Areas {
	const labels = new Int32Array(width * height);
	const areas: Area[] = [{ size: 0, left: 0, top: 0, right: 0, bottom: 0 }];
	const pending = new Int32Array(width * height);
	for (let start = 0; start < data.length; start++) {
		if (!data[start] || labels[start]) continue;
		const label = areas.length;
		const area: Area = { size: 0, left: width, top: height, right: 0, bottom: 0 };
		areas.push(area);
		labels[start] = label;
		pending[0] = start;
		for (let count = 1; count > 0; ) {
			const at = pending[--count]!;
			const x = at % width;
			const y = (at - x) / width;
			area.size++;
			area.left = Math.min(area.left, x);
			area.right = Math.max(area.right, x);
			area.top = Math.min(area.top, y);
			area.bottom = Math.max(area.bottom, y);
			for (let dy = -1; dy <= 1; dy++) {
				for (let dx = -1; dx <= 1; dx++) {
					if (!corners && dx !== 0 && dy !== 0) continue;
					if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
					const next = at + dy * width + dx;
					if (!data[next] || labels[next]) continue;
					labels[next] = label;
					pending[count++] = next;
				}
			}
		}
	}
	return { labels, areas };
}

/** Gives each pixel of `inside` that has no label the one of the nearest pixel that has. Changes `labels`. */
export function spreadLabels(labels: Int32Array, inside: Plane): void {
	const { width, height, data } = inside;
	const queue = new Int32Array(width * height);
	let count = 0;
	for (let at = 0; at < labels.length; at++) if (labels[at]) queue[count++] = at;
	for (let head = 0; head < count; head++) {
		const at = queue[head]!;
		const x = at % width;
		const reach = (next: number, isInImage: boolean) => {
			if (!isInImage || labels[next] || !data[next]) return;
			labels[next] = labels[at]!;
			queue[count++] = next;
		};
		reach(at - 1, x > 0);
		reach(at + 1, x < width - 1);
		reach(at - width, at >= width);
		reach(at + width, at < width * (height - 1));
	}
}

/** The deepest pixel of each label, and how far it is from the edge of its area: where a number or a dot fits best. */
export function deepestPoints(labels: Int32Array, width: number, height: number, count: number) {
	// Distance in thirds of a pixel: 3 to a side and 4 to a corner, once down and once up.
	const depth = new Int32Array(width * height);
	const pull = (at: number, x: number, y: number, dx: number, dy: number, cost: number) => {
		const isInImage = x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height;
		const next = at + dy * width + dx;
		const other = isInImage && labels[next] === labels[at] ? depth[next]! : 0;
		depth[at] = Math.min(depth[at]!, other + cost);
	};
	for (const way of [-1, 1]) {
		for (let index = 0; index < labels.length; index++) {
			const at = way < 0 ? index : labels.length - 1 - index;
			if (!labels[at]) continue;
			const x = at % width;
			const y = (at - x) / width;
			if (way < 0) depth[at] = 1 << 29;
			pull(at, x, y, way, 0, 3);
			pull(at, x, y, 0, way, 3);
			pull(at, x, y, way, way, 4);
			pull(at, x, y, -way, way, 4);
		}
	}
	const deepest = Array.from({ length: count + 1 }, () => ({ x: 0, y: 0, depth: 0 }));
	for (let at = 0; at < labels.length; at++) {
		const label = labels[at]!;
		if (!label || depth[at]! <= deepest[label]!.depth) continue;
		deepest[label] = { x: at % width, y: Math.floor(at / width), depth: depth[at]! };
	}
	return deepest.map((point) => ({ ...point, depth: point.depth / 3 }));
}

/** Draws a line on a mask, a square of side `2 * radius + 1` at each step. */
export function drawLine(
	mask: Plane,
	from: { x: number; y: number },
	to: { x: number; y: number },
	radius: number,
): void {
	const steps = Math.max(1, Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y))));
	for (let step = 0; step <= steps; step++) {
		const x = Math.round(from.x + ((to.x - from.x) * step) / steps);
		const y = Math.round(from.y + ((to.y - from.y) * step) / steps);
		for (let row = Math.max(0, y - radius); row <= Math.min(mask.height - 1, y + radius); row++) {
			for (let column = Math.max(0, x - radius); column <= Math.min(mask.width - 1, x + radius); column++) {
				mask.data[row * mask.width + column] = 1;
			}
		}
	}
}

/** The inside of a polygon, as a mask. */
export function fillPolygon(points: readonly { x: number; y: number }[], width: number, height: number): Plane {
	const mask = newPlane(width, height);
	for (let y = 0; y < height; y++) {
		const crossings = points
			.flatMap((point, index) => {
				const next = points[(index + 1) % points.length]!;
				if (point.y <= y === next.y <= y) return [];
				return [point.x + ((y - point.y) * (next.x - point.x)) / (next.y - point.y)];
			})
			.sort((left, right) => left - right);
		for (let index = 0; index + 1 < crossings.length; index += 2) {
			const from = Math.max(0, Math.ceil(crossings[index]!));
			const to = Math.min(width - 1, Math.floor(crossings[index + 1]!));
			if (to >= from) mask.data.fill(1, y * width + from, y * width + to + 1);
		}
	}
	return mask;
}
