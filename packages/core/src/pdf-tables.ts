// Rows and columns of a table, from where its text sits. Lines already give the rows. A column is known by the
// whitespace beside it, which most rows share whatever their values' lengths.
import type { PdfBox, PdfTextItem, PdfTextPage } from "./documents";
import { readRow } from "./pdf-row-text";
import { columnsOf, findDividers, MAX_COLUMNS, spansOf, TOO_LARGE } from "./pdf-table-columns";
import { type Part, wordsOf } from "./pdf-table-numbers";
import { endOf, type Placed } from "./pdf-table-pieces";
import { spacingOf } from "./pdf-table-spacing";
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
	for (const { of, part } of placed) {
		const own = parts.get(of);
		if (own) own.push(part);
		else parts.set(of, [part]);
	}
	return [...parts].map(([item, own]) => {
		const [from, to] = [own[0]?.from ?? 0, own.at(-1)?.to ?? 1];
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
 * The rows with each item where it would be on a level page. Only OCR gives text askew, and only by a few degrees, but
 * that moves the foot of a column as far as the next one. The page's own text beside a scan is where it is.
 */
function leveledRows(page: PdfTextPage): Placed[][] {
	const rows = page.lines.map(({ items }) => items.filter((item) => item.text.trim()));
	const boxes = rows
		.flat()
		.filter((item) => item.source === "ocr")
		.map((item) => ({ start: item.x, end: endOf(item), middle: item.y + item.height / 2, height: item.height }));
	const { slope } = tiltOf(boxes);
	const levelOf = (item: PdfTextItem): PdfTextItem => {
		if (slope === 0 || item.source !== "ocr") return item;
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
			return wordsOf(item).map((part): Placed => {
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
	const words = leveledRows(page)
		.map((items) => items.filter((item) => !region || isInside(item, region)).sort((one, other) => one.x - other.x))
		.filter((items) => items.length > 0);
	const spacing = spacingOf(words);
	const rows = spansOf(words, spacing);
	const height = median(rows.flat().flatMap(({ items }) => items.map((item) => item.height)));
	const given = options.dividers ? [...options.dividers] : undefined;
	if (given?.some((x, index) => !Number.isFinite(x) || x <= (given[index - 1] ?? 0) || x >= page.width)) {
		throw new RangeError("Table dividers must go up from the left of the page");
	}
	// The ones found may be off the page, as some of its text is.
	const dividers = given ?? findDividers(rows, height, spacing);
	if (dividers.length === 0 || rows.length === 0) return null;
	const columnCount = dividers.length + 1;
	if (columnCount > MAX_COLUMNS || rows.length * columnCount > MAX_CELLS) throw new RangeError(TOO_LARGE);
	const cells = columnsOf(rows, dividers, spacing).map((columns) =>
		columns.map((spans) => cellOf(spans.flatMap(({ items }) => items))),
	);
	return { page: page.number, dividers, rows: cells };
}
