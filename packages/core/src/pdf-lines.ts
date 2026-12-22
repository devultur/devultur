// The geometry of a page's text: where each run PDF.js reads sits on the displayed page, and which runs share a visual
// row. A PDF draws its text in any order, a column at a time, say, so rows come from positions, never from that order.
import type { PageViewport } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PdfBox, PdfTextItem, PdfTextLine } from "./documents";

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

interface PlacedRun {
	item: PdfTextItem;
	/** The way it reads on the page, to the nearest 10°: rotated text never shares a row with the rest. */
	heading: number;
	/** Along the way it reads, and across it: a row's runs share the latter. */
	start: number;
	end: number;
	baseline: number;
	/** The font's size across the row and along it. */
	size: number;
	em: number;
}

interface Row {
	runs: PlacedRun[];
	first: PlacedRun;
}

// Shares of the font's size. Baselines further apart are other rows, a gap under a tenth joins two pieces of one word
// (as PDF.js reads them), and the same text drawn again right there is a bold made by hand, not another amount.
const SAME_ROW = 0.5;
const SAME_WORD = 0.1;
const OVERLAP = 0.3;
const REDRAWN = 0.2;
// Rows a run is compared with, from the last: text of other sizes may start its own between two pieces of one.
const ROWS_LOOKED_AT = 8;

const unit = ([x, y]: Vector): Vector => {
	const length = Math.hypot(x, y) || 1;
	return [x / length, y / length];
};
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1];

function boundsOf(points: Vector[]): PdfBox {
	const xs = points.map(([x]) => x);
	const ys = points.map(([, y]) => y);
	const [x, y] = [Math.min(...xs), Math.min(...ys)];
	return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** A run's box and row on the displayed page. Both text axes count: it may be rotated, mirrored or slanted. */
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
	const reading = unit([ahead[0] - origin[0], ahead[1] - origin[1]]);
	const scale = Math.hypot(ahead[0] - origin[0], ahead[1] - origin[1]);
	const start = dot(origin, reading);
	return {
		item: { ...boundsOf(corners), text: run.str, direction: run.dir },
		heading: (Math.round((Math.atan2(reading[1], reading[0]) * 18) / Math.PI) + 36) % 36,
		start,
		end: start + (isVertical ? run.height : run.width) * scale,
		baseline: dot(origin, [-reading[1], reading[0]]),
		size: (isVertical ? run.width : run.height) * scale,
		em: Math.hypot(...(isVertical ? [c, d] : [a, b])) * scale,
	};
}

const isRedrawn = (run: PlacedRun, previous: PlacedRun) =>
	run.item.text === previous.item.text &&
	Math.abs(run.start - previous.start) < previous.em * REDRAWN &&
	Math.abs(run.baseline - previous.baseline) < previous.size * REDRAWN;

const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/gu;

function lineOf({ runs }: Row): PdfTextLine {
	const ordered = [...runs].sort((one, other) => one.start - other.start);
	const drawn = ordered.filter((run, index) => index === 0 || !isRedrawn(run, ordered[index - 1] as PlacedRun));
	const letters = drawn.map(({ item }) => item.text).join("");
	const isRightToLeft = (letters.match(RIGHT_TO_LEFT)?.length ?? 0) * 2 > (letters.match(/\p{L}/gu)?.length ?? 0);
	if (isRightToLeft) drawn.reverse();
	let text = "";
	for (const [index, run] of drawn.entries()) {
		const previous = drawn[index - 1];
		if (previous) {
			const gap = isRightToLeft ? previous.start - run.end : run.start - previous.end;
			const em = Math.min(run.em, previous.em);
			// Neither apart nor on top of each other: pieces of one word.
			if (gap >= em * SAME_WORD || gap < -em * OVERLAP) text += " ";
		}
		text += run.item.text;
	}
	const items = drawn.map(({ item }) => item);
	const corners = items.flatMap(({ x, y, width, height }): Vector[] => [
		[x, y],
		[x + width, y + height],
	]);
	return { ...boundsOf(corners), text: text.replace(/\s+/g, " ").trim(), items };
}

/** The page's visual rows, top to bottom, each with its text the way it reads across the page. */
export function linesOf(runs: PlacedRun[]): PdfTextLine[] {
	const sorted = [...runs].sort(
		(one, other) => one.heading - other.heading || one.baseline - other.baseline || one.start - other.start,
	);
	const rows: Row[] = [];
	for (const run of sorted) {
		const row = rows
			.slice(-ROWS_LOOKED_AT)
			.reverse()
			.find(
				({ first }) =>
					first.heading === run.heading &&
					Math.abs(run.baseline - first.baseline) <= Math.min(run.size, first.size) * SAME_ROW,
			);
		if (row) row.runs.push(run);
		else rows.push({ runs: [run], first: run });
	}
	return rows
		.map(lineOf)
		.filter((line) => line.text)
		.sort((one, other) => one.y - other.y || one.x - other.x);
}
