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
	/** The row OCR words were found to be on. Those of two rows are never on one line, however near. */
	ocrRow?: number;
}

interface Row {
	ocrRow?: number;
	/** Its largest run's. */
	baseline: number;
	size: number;
	runs: RowRun[];
	/** Where its runs start and end, in quarters of its size: a raised piece is beside one of them. */
	starts: Set<number>;
	ends: Set<number>;
}

// Shares of the font's size. Runs of a row are nearly level. What's left on its own may still be a RAISED smaller piece
// of the row below, or a row drawn a bit off, or centered on, a larger one's.
const LEVEL = 0.25;
const OFF = 0.5;
const RAISED = 0.6;
const SMALLER = 0.8;
const NEXT_TO = 0.3;
// The middle of a digit is this high.
const MIDDLE = 0.35;
// Rows compared on each side of a baseline: enough for the sizes one spot of a page can mix.
const ROWS_LOOKED_AT = 8;
// Text at different angles never shares a row: it can't be told which. Half a degree, in radians, is what the lines of a
// scan with its text recognized may differ by. Straight text is no scan's.
const SAME_ANGLE = Math.PI / 360;
const STRAIGHT = 1e-6;
const QUARTERS: readonly Vector[] = [
	[1, 0],
	[0, 1],
	[-1, 0],
	[0, -1],
];
// Where angles start over: one that text isn't drawn at.
const SEAM = -0.6;
// What comes before a large amount: a minus, a peso, a currency's code.
const isPrefix = (text: string) => /^(?:[^\p{L}\p{N}\s]+|\p{Lu}{1,3}\p{Sc}?)$/u.test(text);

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

const isStraight = (angle: number) => {
	const quarters = angle / (Math.PI / 2);
	return Math.abs(quarters - Math.round(quarters)) < STRAIGHT;
};

/** The runs by the angle they read at. */
function byAngle(runs: PlacedRun[]): PlacedRun[][] {
	const sorted = runs.map((run) => ({ run, angle: angleOf(run) })).sort((one, other) => one.angle - other.angle);
	const straight = new Map<number, PlacedRun[]>();
	const askew: PlacedRun[][] = [];
	let first = Number.NEGATIVE_INFINITY;
	for (const { run, angle } of sorted) {
		if (isStraight(angle)) {
			const quarter = Math.round(angle / (Math.PI / 2));
			const group = straight.get(quarter);
			if (group) group.push(run);
			else straight.set(quarter, [run]);
			continue;
		}
		if (angle - first > SAME_ANGLE) {
			askew.push([]);
			first = angle;
		}
		askew.at(-1)?.push(run);
	}
	return [...straight.values(), ...askew];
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

function addTo(row: Row, runs: RowRun[]) {
	for (const run of runs) {
		row.runs.push(run);
		row.starts.add(quarterOf(row, run.start));
		row.ends.add(quarterOf(row, run.end));
	}
}

/**
 * Whether a whole row is pieces of a larger one, raised and right after its text: footnotes' numbers, ordinals, the cents
 * of prices. Or right before it, a sign or a currency. One that has anything else is a row of its own, however near.
 */
function isRaisedOn(row: Row, small: Row): boolean {
	const rise = row.baseline - small.baseline;
	if (small.size > row.size * SMALLER || rise < 0 || rise > row.size * RAISED) return false;
	const isBeside = (edges: Set<number>, position: number) =>
		[-2, -1, 0, 1].some((offset) => edges.has(quarterOf(row, position) + offset));
	let reach = Number.NEGATIVE_INFINITY;
	return [...small.runs]
		.sort((one, other) => one.start - other.start)
		.every((run) => {
			const isNext = Math.abs(run.start - reach) < run.size * NEXT_TO;
			reach = run.end;
			return isNext || isBeside(row.ends, run.start) || (isPrefix(run.item.text) && isBeside(row.starts, run.end));
		});
}

/** Whether two rows have text in the same column, one over the other. */
function shareColumn(row: Row, small: Row): boolean {
	const runs = [...row.runs, ...small.runs].sort((one, other) => one.start - other.start);
	const ends = new Map([
		[row, Number.NEGATIVE_INFINITY],
		[small, Number.NEGATIVE_INFINITY],
	]);
	const ofSmall = new Set(small.runs);
	return runs.some((run) => {
		const [own, other] = ofSmall.has(run) ? [small, row] : [row, small];
		if ((ends.get(other) ?? 0) - run.start > small.size * NEXT_TO) return true;
		ends.set(own, Math.max(ends.get(own) ?? 0, run.end));
		return false;
	});
}

function isAlignedWith(row: Row, small: Row): boolean {
	const size = Math.min(row.size, small.size);
	const distance = row.baseline - small.baseline;
	const isOff = Math.abs(distance) <= size * OFF;
	const isCentered = Math.abs(distance - (row.size - small.size) * MIDDLE) <= size * LEVEL;
	return isOff || isCentered;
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

/** The rows around a baseline, the nearest first. */
function rowsNear(rows: Row[], baseline: number): Row[] {
	const index = indexFrom(rows, baseline);
	const distanceTo = (row: Row) => Math.abs(row.baseline - baseline);
	return rows
		.slice(Math.max(0, index - ROWS_LOOKED_AT), index + ROWS_LOOKED_AT)
		.sort((one, other) => distanceTo(one) - distanceTo(other));
}

const mayShareRow = (one: { ocrRow?: number }, other: { ocrRow?: number }) =>
	one.ocrRow === undefined || other.ocrRow === undefined || one.ocrRow === other.ocrRow;

/** Rows of runs that are level with each other. */
function levelRows(runs: RowRun[]): Row[] {
	const rows: Row[] = [];
	// From the largest, which set the rows.
	for (const run of [...runs].sort((one, other) => other.size - one.size || one.baseline - other.baseline)) {
		let row = rowsNear(rows, run.baseline).find(
			(near) =>
				Math.abs(near.baseline - run.baseline) <= Math.min(near.size, run.size) * LEVEL && mayShareRow(near, run),
		);
		if (!row) {
			row = { baseline: run.baseline, size: run.size, runs: [], starts: new Set(), ends: new Set() };
			rows.splice(indexFrom(rows, run.baseline), 0, row);
		}
		row.ocrRow ??= run.ocrRow;
		addTo(row, [run]);
	}
	return rows;
}

/** Moves to the row they're part of those that are pieces of a larger one, then those that are just off it. */
function joinRows(rows: Row[]) {
	const fromSmallest = [...rows].sort((one, other) => one.size - other.size);
	for (const belongsTo of [isRaisedOn, isAlignedWith]) {
		for (const small of fromSmallest) {
			if (small.runs.length === 0) continue;
			const row = rowsNear(rows, small.baseline).find(
				(near) =>
					near !== small &&
					near.runs.length > 0 &&
					near.size >= small.size &&
					mayShareRow(near, small) &&
					belongsTo(near, small) &&
					!shareColumn(near, small),
			);
			if (!row) continue;
			row.ocrRow ??= small.ocrRow;
			addTo(row, small.runs.splice(0));
		}
	}
}

/** The rows of the runs that read at one angle. */
function rowsOf(runs: PlacedRun[], axis: Vector): RowRun[][] {
	const across: Vector = [-axis[1], axis[0]];
	const placed = runs.map(({ item, origin, length, size, em, ocrRow }): RowRun => {
		const start = dot(origin, axis);
		return { item, start, end: start + length, baseline: dot(origin, across), size: size || em, em, ocrRow };
	});
	const rows = levelRows(placed.filter((run) => run.item.text.trim()));
	joinRows(rows);
	const filled = rows.filter((row) => row.runs.length > 0);
	// Spaces only part what's there.
	for (const space of placed.filter((run) => !run.item.text.trim())) {
		const [row] = rowsNear(filled, space.baseline);
		if (row && Math.abs(row.baseline - space.baseline) <= row.size * OFF) row.runs.push(space);
	}
	return filled.map((row) => row.runs);
}

/** The quarter turn most of the page's text reads at: a sheet scanned on its side has its first row at the left. */
function mainReading(runs: PlacedRun[]): Vector {
	const lengths = new Map<number, number>();
	for (const run of runs) {
		if (!run.item.text.trim()) continue;
		const quarter = (Math.round(angleOf(run) / (Math.PI / 2)) + 4) % 4;
		lengths.set(quarter, (lengths.get(quarter) ?? 0) + run.length);
	}
	const [longest] = [...lengths].sort((one, other) => other[1] - one[1]);
	return QUARTERS[longest?.[0] ?? 0] ?? [1, 0];
}

/** The page's visual rows, top to bottom as it reads, each with its text the way it reads across the page. */
export function linesOf(runs: PlacedRun[]): PdfTextLine[] {
	const [x, y] = mainReading(runs);
	// Where a box starts along an axis, whichever way it points.
	const startOn = (axisX: number, axisY: number, box: PdfBox) =>
		Math.min(box.x * axisX, (box.x + box.width) * axisX) + Math.min(box.y * axisY, (box.y + box.height) * axisY);
	const top = (box: PdfBox) => startOn(-y, x, box);
	const left = (box: PdfBox) => startOn(x, y, box);
	return byAngle(runs)
		.flatMap((group) => {
			const axis = axisOf(group);
			const isMain = dot(axis, [x, y]) > 1 - STRAIGHT;
			return rowsOf(group, axis).map((row) => {
				const { items, text } = readRow(row);
				const box = boundsOf(items);
				// On a page scanned askew a row's box reaches the ones around it. Its runs were leveled.
				const isLeveled = isMain && row.some(({ item }) => item.source === "ocr");
				const rowTop = isLeveled ? Math.min(...row.map(({ baseline, size }) => baseline - size)) : top(box);
				return { line: { ...box, text, items }, top: rowTop, left: left(box) };
			});
		})
		.sort((one, other) => one.top - other.top || one.left - other.left)
		.map(({ line }) => line);
}
