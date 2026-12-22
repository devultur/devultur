// The geometry of a page's text: where each run PDF.js reads sits on the displayed page, and which runs share a visual
// row. A PDF draws its text in any order, a column at a time, say, so rows come from positions, never from that order.
import type { PageViewport } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PdfBox, PdfTextItem, PdfTextLine } from "./documents";
import { type RowRun, readRow } from "./pdf-row-text";

/** What PDF.js gives for a piece of text drawn in one go. */
export interface TextRun {
	str: string;
	dir: string;
	/** From text space, one unit per em, to the page's own. */
	transform: number[];
	width: number;
	height: number;
}

type Vector = readonly [x: number, y: number];

export interface PlacedRun {
	item: PdfTextItem;
	/** Where it's drawn from, and the way it reads. */
	origin: Vector;
	reading: Vector;
	length: number;
	/** The font's size across the row and along it. */
	size: number;
	em: number;
}

interface Row {
	/** Its largest run's. */
	baseline: number;
	size: number;
	runs: RowRun[];
	/** Where its runs start and end, in quarters of its size: a raised piece is beside one of them. */
	starts: Set<number>;
	ends: Set<number>;
}

// Shares of the font's size. Baselines further apart than SAME_ROW are other rows, except for a RAISED smaller piece.
const SAME_ROW = 0.5;
const LEVEL = 0.1;
const RAISED = 0.6;
const SMALLER = 0.8;
// Rows a run is compared with on each side of its baseline: enough for the sizes one spot of a page can mix.
const ROWS_LOOKED_AT = 8;
// Text at different angles never shares a row: it can't be told which. Half a degree, in radians, is what the lines of a
// scan with its text recognized may differ by.
const SAME_ANGLE = Math.PI / 360;
// Where angles start over: one that text isn't drawn at.
const SEAM = -0.6;
const isSign = (text: string) => /^[^\p{L}\p{N}\s]+$/u.test(text);

const unit = ([x, y]: Vector): Vector => {
	const length = Math.hypot(x, y) || 1;
	return [x / length, y / length];
};
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1];

function boundsOf(boxes: Iterable<PdfBox>): PdfBox {
	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const { x, y, width, height } of boxes) {
		left = Math.min(left, x);
		top = Math.min(top, y);
		right = Math.max(right, x + width);
		bottom = Math.max(bottom, y + height);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/** A run's box on the displayed page. Both text axes count: it may be rotated, mirrored or slanted. */
export function placeRun(run: TextRun, isVertical: boolean, viewport: PageViewport): PlacedRun {
	const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = run.transform;
	const across = unit([a, b]);
	const up = unit([c, d]);
	const at = (alongAcross: number, alongUp: number): Vector =>
		viewport.convertToViewportPoint(
			x + across[0] * alongAcross + up[0] * alongUp,
			y + across[1] * alongAcross + up[1] * alongUp,
		) as [number, number];
	// Vertical writing runs down from the point it's drawn at, which is halfway across its first glyph.
	const corners = isVertical
		? [at(-run.width / 2, 0), at(run.width / 2, 0), at(-run.width / 2, -run.height), at(run.width / 2, -run.height)]
		: [at(0, 0), at(run.width, 0), at(0, run.height), at(run.width, run.height)];
	const origin = at(0, 0);
	const ahead = isVertical ? at(0, -1) : at(1, 0);
	const step: Vector = [ahead[0] - origin[0], ahead[1] - origin[1]];
	const scale = Math.hypot(...step);
	return {
		item: {
			...boundsOf(corners.map(([left, top]) => ({ x: left, y: top, width: 0, height: 0 }))),
			text: run.str,
			direction: run.dir,
		},
		origin,
		reading: unit(step),
		length: (isVertical ? run.height : run.width) * scale,
		size: (isVertical ? run.width : run.height) * scale,
		em: Math.hypot(...(isVertical ? [c, d] : [a, b])) * scale,
	};
}

const angleOf = ({ reading }: PlacedRun) => {
	const angle = Math.atan2(reading[1], reading[0]);
	return angle < SEAM ? angle + 2 * Math.PI : angle;
};

/** The runs by the angle they read at. */
function byAngle(runs: PlacedRun[]): PlacedRun[][] {
	const sorted = runs.map((run) => ({ run, angle: angleOf(run) })).sort((one, other) => one.angle - other.angle);
	const groups: PlacedRun[][] = [];
	let last = Number.NEGATIVE_INFINITY;
	for (const { run, angle } of sorted) {
		if (angle - last > SAME_ANGLE) groups.push([]);
		groups.at(-1)?.push(run);
		last = angle;
	}
	return groups;
}

/** The way a group reads, for all its runs to be measured along one axis: each along its own would drift apart. */
function axisOf(runs: PlacedRun[]): Vector {
	let sum: Vector = [0, 0];
	for (const { item, reading, length } of runs) {
		if (item.text.trim()) sum = [sum[0] + reading[0] * length, sum[1] + reading[1] * length];
	}
	return sum[0] || sum[1] ? unit(sum) : (runs[0]?.reading ?? [1, 0]);
}

const quarterOf = (row: Row, position: number) => Math.floor((position * 4) / row.size);

/**
 * Smaller, raised, and right after a piece of the row: a footnote's number, an ordinal or the cents of a price. Or right
 * before it, a sign: the minus or the peso of a large total.
 */
function isRaisedIn(row: Row, run: RowRun): boolean {
	const rise = row.baseline - run.baseline;
	if (run.size > row.size * SMALLER || rise < 0 || rise > row.size * RAISED) return false;
	const isBeside = (edges: Set<number>, position: number) =>
		[-2, -1, 0, 1].some((offset) => edges.has(quarterOf(row, position) + offset));
	return isBeside(row.ends, run.start) || (isSign(run.item.text) && isBeside(row.starts, run.end));
}

/** The first of the rows, sorted by baseline, that isn't above this one. */
function indexFrom(rows: Row[], baseline: number): number {
	let low = 0;
	let high = rows.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((rows[middle] as Row).baseline < baseline) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** The nearest row a run belongs to. */
function rowFor(rows: Row[], run: RowRun, index: number): Row | undefined {
	const distanceTo = (row: Row) => Math.abs(row.baseline - run.baseline);
	const near = rows
		.slice(Math.max(0, index - ROWS_LOOKED_AT), index + ROWS_LOOKED_AT)
		.sort((one, other) => distanceTo(one) - distanceTo(other));
	const nearest = near[0];
	if (nearest && distanceTo(nearest) <= run.size * LEVEL) return nearest;
	// Before the nearest baseline, which for the cents of a price may be the line above's.
	return (
		near.find((row) => isRaisedIn(row, run)) ??
		near.find((row) => distanceTo(row) <= Math.min(run.size, row.size) * SAME_ROW)
	);
}

/** The rows of the runs that read at one angle. */
function rowsOf(runs: PlacedRun[]): RowRun[][] {
	const axis = axisOf(runs);
	const across: Vector = [-axis[1], axis[0]];
	const rows: Row[] = [];
	const placed = runs.map(({ item, origin, length, size, em }): RowRun => {
		const start = dot(origin, axis);
		return { item, start, end: start + length, baseline: dot(origin, across), size: size || em, em };
	});
	// The largest set the rows, so a raised piece never does. Spaces come last: they only part what's there.
	const isSpace = (run: RowRun) => Number(!run.item.text.trim());
	placed.sort((one, other) => isSpace(one) - isSpace(other) || other.size - one.size || one.baseline - other.baseline);
	for (const run of placed) {
		const index = indexFrom(rows, run.baseline);
		let row = rowFor(rows, run, index);
		if (!row) {
			if (isSpace(run)) continue;
			row = { baseline: run.baseline, size: run.size, runs: [], starts: new Set(), ends: new Set() };
			rows.splice(index, 0, row);
		}
		row.runs.push(run);
		row.starts.add(quarterOf(row, run.start));
		row.ends.add(quarterOf(row, run.end));
	}
	return rows.map((row) => row.runs);
}

/** The page's visual rows, top to bottom, each with its text the way it reads across the page. */
export function linesOf(runs: PlacedRun[]): PdfTextLine[] {
	return byAngle(runs)
		.flatMap(rowsOf)
		.map(readRow)
		.map((row) => ({ ...boundsOf(row.items), ...row }))
		.sort((one, other) => one.y - other.y || one.x - other.x);
}
