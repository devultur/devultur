// Rows and columns of a table, from where its text sits. Lines already give the rows. A column is known by the
// whitespace beside it, which most rows share whatever their values' lengths.
import type { PdfBox, PdfTextItem, PdfTextPage } from "./documents";
import { areTwoAmounts, readRow } from "./pdf-row-text";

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

interface Interval {
	start: number;
	end: number;
}

/** What a row has in one place: a cell, or a part of one. It never goes to two columns. */
interface Span extends Interval {
	items: PdfTextItem[];
	isNumber: boolean;
}

// Shares of the text's height. Words of a cell are closer than PIECE_GAP, but an amount may be nearer the next column.
const PIECE_GAP = 0.8;
const WORD_GAP = 0.12;
// Headers of two columns can be closer than two pieces, though not as close as two words.
const HEADER_GAP = 0.6;
const COLUMN_GAP = 0.8;
// Of the rows with several pieces: how many may be somewhere that is still a gap.
const FEW_ROWS = 1 / 3;
const MAX_COLUMNS = 256;
const MAX_CELLS = 250_000;

// With cents or thousands: "12,50", "$ 1.250.000", "(1,250.00)", "12.50 CR". Not "12", "2026" or "12.10.2026".
const AMOUNT =
	/^[^\p{L}\p{N}]*(?:\p{Lu}{1,3}\p{Sc}?\s?)?[^\p{L}\p{N}]*(?:\p{Nd}{1,3}(?:[.,'’\u066c\s]\p{Nd}{3})+(?:[.,\u066b]\p{Nd}{1,2})?|\p{Nd}+[.,\u066b]\p{Nd}{2})[^\p{L}\p{N}]*(?:CR|DB|DR)?$/u;
const NUMBER = /^[^\p{L}\p{N}]*\p{Nd}[\p{Nd}.,'’\s]*[^\p{L}\p{N}]*$/u;

const endOf = ({ x, width }: PdfTextItem) => x + width;
const median = (values: number[]) => [...values].sort((one, other) => one - other)[values.length >> 1] ?? 0;

function spanOf(items: PdfTextItem[]): Span {
	const text = items
		.map((item) => item.text)
		.join(" ")
		.trim();
	return {
		items,
		start: Math.min(...items.map(({ x }) => x)),
		end: Math.max(...items.map(endOf)),
		isNumber: NUMBER.test(text) || AMOUNT.test(text),
	};
}

/** A row's items, from left to right, split wherever `isApart` says. */
function split(items: PdfTextItem[], isApart: (before: PdfTextItem[], next: PdfTextItem, gap: number) => boolean) {
	const pieces: PdfTextItem[][] = [];
	let reach = 0;
	for (const item of items) {
		const piece = pieces.at(-1);
		if (piece && !isApart(piece, item, item.x - reach)) piece.push(item);
		else pieces.push([item]);
		reach = piece?.includes(item) ? Math.max(reach, endOf(item)) : endOf(item);
	}
	return pieces;
}

/** An amount is a piece of its own: what's before it may be a description that reaches its column. */
function piecesOf(items: PdfTextItem[]): Span[] {
	const isApart = (before: PdfTextItem[], next: PdfTextItem, gap: number) => {
		const last = before.at(-1) as PdfTextItem;
		if (gap > next.height * PIECE_GAP) return true;
		const text = before.map((item) => item.text).join("");
		if (areTwoAmounts(text, next.text) || areTwoAmounts(last.text, next.text)) return true;
		return gap > next.height * WORD_GAP && (AMOUNT.test(next.text) || AMOUNT.test(last.text));
	};
	return split(items, isApart).map(spanOf);
}

/** Where few rows have anything, from edge to edge of the page. Each row counts once: its pieces don't overlap. */
function gapsOf(rows: Span[][]): Interval[] {
	const most = Math.floor(rows.length * FEW_ROWS);
	const edges = rows
		.flat()
		.flatMap(({ start, end }) => [
			{ at: start, change: 1 },
			{ at: end, change: -1 },
		])
		.sort((one, other) => one.at - other.at || one.change - other.change);
	const gaps: Interval[] = [];
	let count = 0;
	let start: number | undefined = Number.NEGATIVE_INFINITY;
	for (const { at, change } of edges) {
		count += change;
		if (start === undefined && count <= most) start = at;
		if (start !== undefined && count > most) {
			if (at > start) gaps.push({ start, end: at });
			start = undefined;
		}
	}
	if (start !== undefined) gaps.push({ start, end: Number.POSITIVE_INFINITY });
	return gaps;
}

/** Spans that overlap, or nearly, as one. */
function clustersOf(spans: Span[], height: number): Interval[] {
	const clusters: Interval[] = [];
	for (const { start, end } of [...spans].sort((one, other) => one.start - other.start)) {
		const last = clusters.at(-1);
		if (last && start - last.end < height * COLUMN_GAP) last.end = Math.max(last.end, end);
		else clusters.push({ start, end });
	}
	return clusters;
}

/**
 * The limits between columns in a gap. The columns beside it reach as far in as their longest value. What sits inside is
 * of a column few rows use, like the credits of an account. What crosses it all, like a total's label, says nothing.
 */
function dividersIn(gap: Interval, spans: Span[], height: number): number[] {
	const touching = spans.filter(({ start, end }) => start < gap.end && end > gap.start);
	const entersLeft = touching.filter(({ start, end }) => start < gap.start && end <= gap.end);
	const entersRight = touching.filter(({ start, end }) => start >= gap.start && end > gap.end);
	const inside = touching.filter(({ start, end }) => start >= gap.start && end <= gap.end);
	const left = Math.max(gap.start, ...entersLeft.map(({ end }) => end));
	const right = Math.min(gap.end, ...entersRight.map(({ start }) => start));
	const columns = clustersOf(inside, height);
	const dividers: number[] = [];
	let reach = left;
	for (const { start, end } of columns) {
		// Where they overlap, text starts in its own column and a number ends in its own.
		if (Number.isFinite(reach)) dividers.push(reach < start ? (reach + start) / 2 : start);
		reach = end;
	}
	if (Number.isFinite(reach) && Number.isFinite(right)) {
		if (reach <= right) dividers.push((reach + right) / 2);
		else dividers.push(columns.length > 0 ? reach : (reach + right) / 2);
	}
	return dividers;
}

function findDividers(rows: PdfTextItem[][]): number[] {
	const table = rows.map(piecesOf).filter((spans) => spans.length > 1);
	if (table.length < 2) return [];
	const spans = table.flat();
	const height = median(spans.flatMap(({ items }) => items.map((item) => item.height)));
	const dividers = gapsOf(table).flatMap((gap) => dividersIn(gap, spans, height));
	return [...new Set(dividers)].sort((one, other) => one - other);
}

/** Splits a piece that covers a divider only between two of its words, and only those `gap` apart. */
function cutAt(dividers: readonly number[], spans: Span[], gap: number): Span[] {
	return spans.flatMap((span) => {
		const isApart = (before: PdfTextItem[], next: PdfTextItem, width: number) => {
			const reach = Math.max(...before.map(endOf));
			return width > next.height * gap && dividers.some((x) => x >= reach && x <= next.x);
		};
		return split(span.items, isApart).map(spanOf);
	});
}

/** Text goes where it starts, and a number where it ends: that's how they line up. */
function columnOf({ start, end, isNumber }: Span, dividers: readonly number[]): number {
	const index = dividers.findIndex((x) => (isNumber ? end <= x : start < x));
	return index < 0 ? dividers.length : index;
}

function cellOf(items: PdfTextItem[]): PdfTableCell | null {
	if (items.length === 0) return null;
	const row = readRow(
		items.map((item) => ({
			item,
			start: item.x,
			end: endOf(item),
			baseline: item.y + item.height,
			size: item.height,
			em: item.height,
		})),
	);
	const x = Math.min(...items.map((item) => item.x));
	const y = Math.min(...items.map((item) => item.y));
	return {
		x,
		y,
		width: Math.max(...items.map(endOf)) - x,
		height: Math.max(...items.map((item) => item.y + item.height)) - y,
		...row,
	};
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
		.map(({ items }) =>
			items
				.filter((item) => item.text.trim() && (!region || isInside(item, region)))
				.sort((one, other) => one.x - other.x),
		)
		.filter((row) => row.length > 0);
	const dividers = options.dividers ? [...options.dividers] : findDividers(rows);
	if (dividers.some((x, index) => !Number.isFinite(x) || x <= (dividers[index - 1] ?? 0) || x >= page.width)) {
		throw new RangeError("Table dividers must go up from the left of the page");
	}
	if (dividers.length === 0 || rows.length === 0) return null;
	const columnCount = dividers.length + 1;
	if (columnCount > MAX_COLUMNS || rows.length * columnCount > MAX_CELLS) throw new RangeError("Table too large");
	const cells = rows.map((row) => {
		const columns = Array.from({ length: columnCount }, (): PdfTextItem[] => []);
		for (const span of cutAt(dividers, piecesOf(row), options.dividers ? 0 : HEADER_GAP)) {
			columns[columnOf(span, dividers)]?.push(...span.items);
		}
		return columns.map(cellOf);
	});
	return { page: page.number, dividers, rows: cells };
}
