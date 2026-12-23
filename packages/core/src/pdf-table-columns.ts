// The columns of a table's rows: the pieces of text in each row, where the space between them is, and which piece goes in
// which column.
import { isNumber } from "./pdf-table-numbers";
import { endOf, type Placed, piecesOf, WORD_GAP } from "./pdf-table-pieces";
import type { Spacing } from "./pdf-table-spacing";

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

// Of the text's height.
const COLUMN_GAP = 0.8;
// Of the rows with several pieces: how many may be somewhere that is still a gap.
const FEW_ROWS = 1 / 3;
export const MAX_COLUMNS = 256;
export const TOO_LARGE = "Table too large";

const textOf = (items: Placed[]) =>
	items
		.map((item) => item.text)
		.join(" ")
		.trim();

function spanOf(items: Placed[], row: number): Span {
	const start = items.reduce((least, { x }) => Math.min(least, x), Number.POSITIVE_INFINITY);
	const end = items.reduce((most, item) => Math.max(most, endOf(item)), Number.NEGATIVE_INFINITY);
	return { items, start, end, isNumber: isNumber(textOf(items)), row };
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

export const spansOf = (rows: Placed[][], spacing: Spacing): Span[][] =>
	rows.map((row, index) => piecesOf(row, spacing).map((piece) => spanOf(piece, index)));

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

/** How many of the dividers, which go up, are to the left of `x`. */
function countUnder(dividers: readonly number[], x: number): number {
	let [low, high] = [0, dividers.length];
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((dividers[middle] ?? 0) < x) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** Splits a piece that covers a divider only between two of its words, and only those `gap` apart. */
function cutAt(dividers: readonly number[], spans: Span[], gap: number): Span[] {
	return spans.flatMap((span) => {
		if (span.items.length === 1) return span;
		const isApart = (_before: Placed[], next: Placed, width: number) => {
			if (next.isBound || width <= next.height * gap) return false;
			return (dividers[countUnder(dividers, next.x - width)] ?? Number.POSITIVE_INFINITY) <= next.x;
		};
		return split(span.items, isApart).map((piece) => spanOf(piece, span.row));
	});
}

/** Text goes where it starts, and a number where most of it is. */
function columnOf({ start, end, isNumber: isNumeric }: Span, dividers: readonly number[]): number {
	const at = isNumeric ? (start + end) / 2 : start;
	return countUnder(dividers, at) + (dividers[countUnder(dividers, at)] === at ? 1 : 0);
}

/** Each row's pieces, by column. */
export function columnsOf(rows: Span[][], dividers: readonly number[], { header: headerGap }: Spacing): Span[][][] {
	const firstNumbers = rows.findIndex((spans) => spans.some((span) => span.isNumber));
	return rows.map((spans, index) => {
		const columns = Array.from({ length: dividers.length + 1 }, (): Span[] => []);
		// Above the first numbers are the headers, which may be as close as two words.
		const isHeader = index < firstNumbers;
		for (const span of cutAt(dividers, spans, isHeader ? WORD_GAP : headerGap)) {
			columns[columnOf(span, dividers)]?.push(span);
		}
		return columns;
	});
}

/**
 * In each column of numbers where a row has two, or in any where one has an amount's place empty and something after,
 * the middle between them: it was two columns.
 */
function missingDividers(rows: Span[][], dividers: readonly number[], spacing: Spacing): number[] {
	const table = columnsOf(rows, dividers, spacing);
	return Array.from({ length: dividers.length + 1 }, (_, column) => {
		const cells = table.map((columns) => columns[column] ?? []).filter((spans) => spans.length > 0);
		const areNumbers = cells.filter((spans) => spans.every((span) => span.isNumber)).length * 2 > cells.length;
		for (const spans of cells) {
			for (const [index, next] of spans.entries()) {
				const last = spans[index - 1];
				if (!last || next.start < last.end) continue;
				const isAmountPlace = last.items.some((item) => spacing.amountPlaces.has(item));
				if (isAmountPlace || (areNumbers && last.isNumber && next.isNumber)) return [(last.end + next.start) / 2];
			}
		}
		return [];
	}).flat();
}

export function findDividers(rows: Span[][], height: number, spacing: Spacing): number[] {
	const table = rows.filter((spans) => spans.length > 1);
	if (table.length < 2) return [];
	const spans = table.flat();
	const gaps = gapsOf(table);
	// There's a limit in each, save the page's sides.
	if (gaps.length > MAX_COLUMNS + 1) throw new RangeError(TOO_LARGE);
	const found = new Set(gaps.flatMap((gap) => dividersIn(gap, spans, height)));
	const sorted = () => [...found].sort((one, other) => one - other);
	while (found.size < MAX_COLUMNS) {
		const { size } = found;
		for (const missing of missingDividers(table, sorted(), spacing)) found.add(missing);
		if (found.size === size) break;
	}
	return sorted();
}
