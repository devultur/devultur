// Rows and columns of a table, from where its text sits. Lines already give the rows. A column is known by the
// whitespace beside it, which most rows share whatever their values' lengths.
import type { PdfBox, PdfTextItem, PdfTextPage } from "./documents";
import { readRow } from "./pdf-row-text";
import { columnsOf, endOf, findDividers, MAX_COLUMNS, type Placed, piecesOf } from "./pdf-table-columns";
import { type Part, splitNumbers } from "./pdf-table-numbers";
import { median, tiltOf } from "./pdf-tilt";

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
	/**
	 * Only the text whose center is in here. A page's titles and totals blur its columns. On a page scanned askew, this
	 * and `dividers` are where they'd be with the page turned level around its center.
	 */
	region?: PdfBox;
	/** The columns' limits when they're known, instead of finding them. */
	dividers?: readonly number[];
}

const MAX_CELLS = 250_000;

/** The page's own items, or what a cell has of one it shares with another. */
function itemsOf(placed: Placed[]): PdfTextItem[] {
	const parts = new Map<PdfTextItem, Part[]>();
	for (const { of, part } of placed) parts.set(of, [...(parts.get(of) ?? []), part]);
	return [...parts].map(([item, own]) => {
		const from = Math.min(...own.map((part) => part.from));
		const to = Math.max(...own.map((part) => part.to));
		if (from === 0 && to === 1) return item;
		const text = own.map((part) => part.text).join(" ");
		return { ...item, text, x: item.x + from * item.width, width: (to - from) * item.width };
	});
}

function cellOf(placed: Placed[]): PdfTableCell | null {
	const items = itemsOf(placed);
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
 * The rows with each item where it would be on a level page. Only OCR gives pages askew, and only by a few degrees, but
 * that moves the foot of a column as far as the next one.
 */
function leveledRows(page: PdfTextPage): Placed[][] {
	const rows = page.lines.map(({ items }) => items.filter((item) => item.text.trim()));
	const isScan = rows.some((items) => items.some((item) => item.source === "ocr"));
	const boxes = rows.flat().map((item) => ({
		start: item.x,
		end: endOf(item),
		middle: item.y + item.height / 2,
		height: item.height,
	}));
	const slope = isScan ? tiltOf(boxes).slope : 0;
	const levelOf = (item: PdfTextItem): PdfTextItem => {
		if (slope === 0) return item;
		const height = Math.max(item.height / 2, item.height - Math.abs(slope) * item.width);
		const middle = item.y + item.height / 2;
		// What the tilt adds to the width of a box is at its sides, by its height.
		const x = item.x + slope * (middle - page.height / 2);
		const y = middle - height / 2 - slope * (item.x + item.width / 2 - page.width / 2);
		return { ...item, x, y, height };
	};
	return rows.map((items) =>
		items.flatMap((item) => {
			const level = levelOf(item);
			return splitNumbers(item).map((part): Placed => {
				const width = (part.to - part.from) * level.width;
				return { ...level, text: part.text, x: level.x + part.from * level.width, width, of: item, part };
			});
		}),
	);
}

/**
 * The page's text as one table, or null when no columns are found. For upright pages. Which columns mean what is up to
 * the app, and so is telling a movement from a header.
 */
export function reconstructPdfTable(page: PdfTextPage, options: PdfTableOptions = {}): PdfTable | null {
	const { region } = options;
	const rows = leveledRows(page)
		.map((items) => items.filter((item) => !region || isInside(item, region)).sort((one, other) => one.x - other.x))
		.filter((items) => items.length > 0)
		.map(piecesOf);
	const height = median(rows.flat().flatMap(({ items }) => items.map((item) => item.height)));
	const dividers = options.dividers ? [...options.dividers] : findDividers(rows, height);
	if (dividers.some((x, index) => !Number.isFinite(x) || x <= (dividers[index - 1] ?? 0) || x >= page.width)) {
		throw new RangeError("Table dividers must go up from the left of the page");
	}
	if (dividers.length === 0 || rows.length === 0) return null;
	const columnCount = dividers.length + 1;
	if (columnCount > MAX_COLUMNS || rows.length * columnCount > MAX_CELLS) throw new RangeError("Table too large");
	const cells = columnsOf(rows, dividers).map((columns) =>
		columns.map((spans) => cellOf(spans.flatMap(({ items }) => items))),
	);
	return { page: page.number, dividers, rows: cells };
}
