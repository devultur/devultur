// Rows and columns of a table, from where its text sits. Lines already give the rows. A column is known by the
// whitespace beside it, which most rows share whatever their values' lengths.
import type { PdfBox, PdfTextItem, PdfTextPage } from "./documents";

export interface PdfTableCell extends PdfBox {
	text: string;
	items: PdfTextItem[];
}

export interface PdfTable {
	page: number;
	/** Where one column ends and the next begins, in points from the left of the displayed page. */
	dividers: number[];
	/** Every row has a cell per column, null where it has nothing. */
	rows: (PdfTableCell | null)[][];
}

export interface PdfTableOptions {
	/** Only the text whose center is in here. A page's titles and totals blur its columns. */
	region?: PdfBox;
	/** The columns' limits when they're known, instead of finding them. */
	dividers?: readonly number[];
}

/** From `start` to `end`, across the page. */
interface Span {
	start: number;
	end: number;
}

// Shares of the text's height. Words of a cell are closer than a column's gap.
const COLUMN_GAP = 1.3;
const WORD_GAP = 0.12;
// Of the rows with several columns: how many leave a gap empty for it to be one.
const MOST_ROWS = 0.6;
const MAX_COLUMNS = 256;
const MAX_CELLS = 250_000;

const byPosition = (one: PdfTextItem, other: PdfTextItem) => one.x - other.x;

function cellOf(items: PdfTextItem[]): PdfTableCell | null {
	if (items.length === 0) return null;
	const x = Math.min(...items.map((item) => item.x));
	const y = Math.min(...items.map((item) => item.y));
	const right = Math.max(...items.map((item) => item.x + item.width));
	const bottom = Math.max(...items.map((item) => item.y + item.height));
	let text = "";
	let reach = x;
	for (const item of items) {
		if (text && item.x - reach > item.height * WORD_GAP) text += " ";
		text += item.text;
		reach = Math.max(reach, item.x + item.width);
	}
	return { x, y, width: right - x, height: bottom - y, text: text.replace(/\s+/g, " ").trim(), items };
}

/** The pieces of a row that a column's gap parts. */
function spansOf(row: PdfTextItem[]): Span[] {
	const spans: Span[] = [];
	for (const { x, width, height, text } of row) {
		if (!text.trim()) continue;
		const last = spans.at(-1);
		if (last && x - last.end <= height * COLUMN_GAP) last.end = Math.max(last.end, x + width);
		else spans.push({ start: x, end: x + width });
	}
	return spans;
}

/** Where most rows with several pieces have none. */
function commonGaps(rows: Span[][]): Span[] {
	const edges = rows.flatMap((spans) =>
		spans.slice(1).flatMap(({ start }, index) => [
			{ at: (spans[index] as Span).end, change: 1 },
			{ at: start, change: -1 },
		]),
	);
	const needed = Math.max(2, Math.ceil(rows.length * MOST_ROWS));
	const gaps: Span[] = [];
	let count = 0;
	let start = 0;
	for (const { at, change } of edges.sort((one, other) => one.at - other.at || one.change - other.change)) {
		if (change === 1 && count === needed - 1) start = at;
		if (change === -1 && count === needed && at > start) gaps.push({ start, end: at });
		count += change;
	}
	return gaps;
}

/**
 * What a piece takes of its column. A long value that enters a gap most rows leave empty stops there, and one that
 * crosses it, like a total's label, isn't of any column. One inside the gap is of a column few rows use.
 */
function columnPart(span: Span, gaps: Span[]): Span[] {
	let { start, end } = span;
	for (const gap of gaps) {
		if (span.start < gap.start && span.end > gap.end) return [];
		if (span.start < gap.start && span.end > gap.start) end = Math.min(end, gap.start);
		if (span.start < gap.end && span.end > gap.end) start = Math.max(start, gap.end);
	}
	return [{ start, end }];
}

/** The middle of every space between columns, whether or not a row has something on both sides: debits and credits. */
function findDividers(rows: PdfTextItem[][]): number[] {
	const table = rows.map((items) => ({ items, spans: spansOf(items) })).filter(({ spans }) => spans.length > 1);
	const gaps = commonGaps(table.map(({ spans }) => spans));
	if (gaps.length === 0) return [];
	const heights = table.flatMap(({ items }) => items.map(({ height }) => height)).sort((one, other) => one - other);
	const wide = (heights[heights.length >> 1] ?? 0) * COLUMN_GAP;
	const parts = table
		.flatMap(({ spans }) => spans.flatMap((span) => columnPart(span, gaps)))
		.sort((one, other) => one.start - other.start);
	const dividers: number[] = [];
	let reach = parts[0]?.end ?? 0;
	for (const { start, end } of parts) {
		const isCommon = gaps.some((gap) => gap.start < start && gap.end > reach);
		if (start - reach > wide || (start > reach && isCommon)) dividers.push((reach + start) / 2);
		reach = Math.max(reach, end);
	}
	return dividers;
}

function isInside(item: PdfTextItem, region: PdfBox): boolean {
	const x = item.x + item.width / 2;
	const y = item.y + item.height / 2;
	return x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height;
}

/**
 * The page's text as one table, or null when no columns are found. For upright pages. Which columns mean what is up to
 * the app, and so is telling a movement from a header.
 */
export function reconstructPdfTable(page: PdfTextPage, options: PdfTableOptions = {}): PdfTable | null {
	const { region } = options;
	const rows = page.lines
		.map(({ items }) => items.filter((item) => !region || isInside(item, region)).sort(byPosition))
		.filter((row) => row.some(({ text }) => text.trim()));
	const dividers = options.dividers ? [...options.dividers] : findDividers(rows);
	if (dividers.some((x, index) => !Number.isFinite(x) || x <= (dividers[index - 1] ?? 0) || x >= page.width)) {
		throw new RangeError("Table dividers must go up from the left of the page");
	}
	if (dividers.length === 0 || rows.length === 0) return null;
	const columnCount = dividers.length + 1;
	if (columnCount > MAX_COLUMNS || rows.length * columnCount > MAX_CELLS) throw new RangeError("Table too large");
	const cells = rows.map((row) => {
		const columns = Array.from({ length: columnCount }, (): PdfTextItem[] => []);
		for (const item of row) {
			const index = dividers.findIndex((x) => item.x + item.width / 2 < x);
			columns.at(index)?.push(item);
		}
		return columns.map(cellOf);
	});
	return { page: page.number, dividers, rows: cells };
}
