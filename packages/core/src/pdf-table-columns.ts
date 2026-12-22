// The columns of a table's rows: the pieces of text in each row, where the space between them is, and which piece goes in
// which column.
import type { PdfTextItem } from "./documents";
import { areOneNumber, areTwoNumbers, isAmount, isNumber, type Part } from "./pdf-table-numbers";

/** Text of one cell where it would be on a level page, and what it's a part of. */
export interface Placed extends PdfTextItem {
	of: PdfTextItem;
	part: Part;
}

interface Interval {
	start: number;
	end: number;
}

/** What a row has in one place: a cell, or a part of one. It never goes to two columns. */
interface Span extends Interval {
	items: Placed[];
	isNumber: boolean;
	row: number;
}

// Shares of the text's height. Words of a cell are closer than PIECE_GAP, but an amount may be nearer the next column.
const PIECE_GAP = 0.8;
const WORD_GAP = 0.12;
// Headers of two columns can be closer than two pieces, though not as close as two words.
const HEADER_GAP = 0.6;
const COLUMN_GAP = 0.8;
// Of the rows with several pieces: how many may be somewhere that is still a gap.
const FEW_ROWS = 1 / 3;
export const MAX_COLUMNS = 256;

export const endOf = ({ x, width }: PdfTextItem) => x + width;
const textOf = (items: Placed[]) =>
	items
		.map((item) => item.text)
		.join(" ")
		.trim();

function spanOf(items: Placed[], row: number): Span {
	const start = Math.min(...items.map(({ x }) => x));
	return { items, start, end: Math.max(...items.map(endOf)), isNumber: isNumber(textOf(items)), row };
}

/** A row's items, from left to right, split wherever `isApart` says. */
function split(items: Placed[], isApart: (before: Placed[], next: Placed, gap: number) => boolean) {
	const pieces: Placed[][] = [];
	let reach = 0;
	for (const item of items) {
		const piece = pieces.at(-1);
		const isNext = piece && !isApart(piece, item, item.x - reach);
		if (isNext) piece.push(item);
		else pieces.push([item]);
		reach = isNext ? Math.max(reach, endOf(item)) : endOf(item);
	}
	return pieces;
}

/** An amount is a piece of its own: what's before it may be a description that reaches its column. */
export function piecesOf(items: Placed[], row: number): Span[] {
	const isApart = (before: Placed[], next: Placed, gap: number) => {
		const last = before.at(-1)?.text ?? "";
		const text = textOf(before);
		if (areOneNumber(text, next.text, gap / next.height)) return false;
		if (gap > next.height * PIECE_GAP) return true;
		const areTwo = areTwoNumbers(text, next.text) || areTwoNumbers(last, next.text);
		if (gap <= next.height * WORD_GAP) return areTwo && isAmount(next.text);
		return areTwo || isAmount(next.text) || isAmount(text) || isAmount(last);
	};
	return split(items, isApart).map((piece) => spanOf(piece, row));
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

/**
 * Spans that overlap, or nearly, as one. Numbers of a column always overlap, since they line up on the right, and what
 * one row has in two pieces is never in one column.
 */
function clustersOf(spans: Span[], height: number): Interval[] {
	const clusters: (Interval & { rows: Set<number>; hasNumber: boolean })[] = [];
	for (const { start, end, isNumber: isNumeric, row } of [...spans].sort((one, other) => one.start - other.start)) {
		const last = clusters.at(-1);
		const near = last && (last.hasNumber && isNumeric ? 0 : height * COLUMN_GAP);
		if (last && near !== undefined && start - last.end <= near && !last.rows.has(row)) {
			last.end = Math.max(last.end, end);
			last.rows.add(row);
			last.hasNumber ||= isNumeric;
			continue;
		}
		clusters.push({ start, end, rows: new Set([row]), hasNumber: isNumeric });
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

/** Splits a piece that covers a divider only between two of its words, and only those `gap` apart. */
function cutAt(dividers: readonly number[], spans: Span[], gap: number): Span[] {
	return spans.flatMap((span) => {
		const isApart = (before: Placed[], next: Placed, width: number) => {
			const reach = Math.max(...before.map(endOf));
			return width > next.height * gap && dividers.some((x) => x >= reach && x <= next.x);
		};
		return split(span.items, isApart).map((piece) => spanOf(piece, span.row));
	});
}

/** Text goes where it starts, and a number where most of it is. */
function columnOf({ start, end, isNumber: isNumeric }: Span, dividers: readonly number[]): number {
	const at = isNumeric ? (start + end) / 2 : start;
	const index = dividers.findIndex((x) => at < x);
	return index < 0 ? dividers.length : index;
}

/** Each row's pieces, by column. */
export function columnsOf(rows: Span[][], dividers: readonly number[]): Span[][][] {
	const firstNumbers = rows.findIndex((spans) => spans.some((span) => span.isNumber));
	return rows.map((spans, index) => {
		const columns = Array.from({ length: dividers.length + 1 }, (): Span[] => []);
		// Above the first numbers are the headers, which may be as close as two words.
		const isHeader = index < firstNumbers;
		for (const span of cutAt(dividers, spans, isHeader ? WORD_GAP : HEADER_GAP)) {
			columns[columnOf(span, dividers)]?.push(span);
		}
		return columns;
	});
}

/** Between two amounts that a row has in one column of numbers: it was two columns. */
function missingDivider(rows: Span[][], dividers: readonly number[]): number | undefined {
	const table = columnsOf(rows, dividers);
	for (let column = 0; column <= dividers.length; column++) {
		const cells = table.map((columns) => columns[column] ?? []).filter((spans) => spans.length > 0);
		if (cells.filter((spans) => spans.every((span) => span.isNumber)).length * 2 <= cells.length) continue;
		for (const spans of cells) {
			for (const [index, next] of spans.entries()) {
				const last = spans[index - 1];
				if (last?.isNumber && next.isNumber && next.start >= last.end) return (last.end + next.start) / 2;
			}
		}
	}
	return undefined;
}

export function findDividers(rows: Span[][], height: number): number[] {
	const table = rows.filter((spans) => spans.length > 1);
	if (table.length < 2) return [];
	const spans = table.flat();
	const found = gapsOf(table).flatMap((gap) => dividersIn(gap, spans, height));
	const dividers = [...new Set(found)].sort((one, other) => one - other);
	while (dividers.length < MAX_COLUMNS) {
		const missing = missingDivider(table, dividers);
		if (missing === undefined || dividers.includes(missing)) break;
		dividers.push(missing);
		dividers.sort((one, other) => one - other);
	}
	return dividers;
}
