// The text of one visual row. What matters most is what goes together: two amounts read as one, or an amount with its
// footnote's number, are wrong data. So pieces join only when nothing says otherwise, and a doubt is a space.
import type { PdfTextItem } from "./documents";

/** A run measured along its row. */
export interface RowRun {
	item: PdfTextItem;
	start: number;
	end: number;
	baseline: number;
	/** The font's size across the row and along it. */
	size: number;
	em: number;
	ocrRow?: number;
}

interface Word {
	runs: RowRun[];
	start: number;
	end: number;
	em: number;
	/** Neither for a number, which reads left to right in any language. */
	direction: "ltr" | "rtl" | "neither";
}

// Shares of the font's size. Pieces of a word touch, on one baseline. PDF.js tells words apart by the same tenth.
const TOUCHING = 0.1;
// Two digits, though, may be two cells that nearly touch.
const TOUCHING_DIGITS = 0.04;
const LEVEL = 0.1;
const SAME_SIZE = 0.9;
// Text drawn again this close is a bold made by hand: no letter is this narrow.
const REDRAWN = 0.1;
const RUNS_LOOKED_AT = 8;
// In runs, which may be of a letter each.
const LONGEST_AMOUNT = 24;
// Words further apart than an em are in different columns, and numbers closer than any space are parts of one.
const COLUMN_GAP = 1;
const NUMBER_GAP = 0.25;

// Letters only: digits read from the left in these scripts too.
const RIGHT_TO_LEFT = /(?=\p{L})[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/gu;

const isLevel = (one: RowRun, other: RowRun, tolerance: number) =>
	Math.abs(one.baseline - other.baseline) < Math.min(one.size, other.size) * tolerance;
const isSameSize = (one: RowRun, other: RowRun) =>
	Math.min(one.size, other.size) > Math.max(one.size, other.size) * SAME_SIZE;

const isRedrawn = (run: RowRun, previous: RowRun) => {
	const shift = run.start - previous.start;
	return (
		run.item.text === previous.item.text &&
		shift < run.em * REDRAWN &&
		isLevel(run, previous, REDRAWN) &&
		isSameSize(run, previous)
	);
};

const AMOUNT = /^[^\p{L}\p{N}]*\p{Nd}+(?:[.,\u066b\u066c]\p{Nd}{3})*[.,\u066b]\p{Nd}{2}[^\p{L}\p{N}]*$/u;
// With its thousands apart: "1,23" and "4.56" are pieces of one, "1.20" and "9.50" aren't.
const GROUPED =
	/^[^\p{L}\p{N}]*\p{Nd}{1,3}([.,\u066c])\p{Nd}{3}(?:\1\p{Nd}{3})*(?!\1)[.,\u066b]\p{Nd}{2}[^\p{L}\p{N}]*$/u;

const textOf = (runs: RowRun[]) => runs.map(({ item }) => item.text).join("");
export const areTwoAmounts = (one: string, other: string) =>
	AMOUNT.test(one) && AMOUNT.test(other) && !GROUPED.test(one + other);

/** Whether a run goes on with a word that ends in `previous`. */
function isSameWord(word: RowRun[], previous: RowRun, run: RowRun): boolean {
	const areDigits = /\p{Nd}$/u.test(previous.item.text) && /^\p{Nd}/u.test(run.item.text);
	const tolerance = Math.min(run.em, previous.em) * (areDigits ? TOUCHING_DIGITS : TOUCHING);
	if (Math.abs(run.start - previous.end) >= tolerance) return false;
	// Two whole amounts are two, touching or not.
	if (areTwoAmounts(textOf(word.slice(-LONGEST_AMOUNT)), run.item.text)) return false;
	if (!isLevel(run, previous, LEVEL)) return false;
	// Small capitals change size within a word. A number doesn't.
	return isSameSize(run, previous) || (/\p{L}$/u.test(previous.item.text) && /^\p{L}/u.test(run.item.text));
}

function directionOf(text: string): Word["direction"] {
	if (text.search(RIGHT_TO_LEFT) >= 0) return "rtl";
	return /\p{L}/u.test(text) ? "ltr" : "neither";
}

/** The row's words from left to right, spaces and repeated text gone. */
function wordsOf(runs: RowRun[]): Word[] {
	const words: RowRun[][] = [];
	const kept: RowRun[] = [];
	let isAfterSpace = false;
	for (const run of [...runs].sort((one, other) => one.start - other.start)) {
		if (!run.item.text.trim()) {
			isAfterSpace = true;
			continue;
		}
		if (kept.slice(-RUNS_LOOKED_AT).some((previous) => isRedrawn(run, previous))) continue;
		const previous = kept.at(-1);
		const word = words.at(-1);
		if (word && previous && !isAfterSpace && isSameWord(word, previous, run)) word.push(run);
		else words.push([run]);
		kept.push(run);
		isAfterSpace = false;
	}
	return words.map((pieces) => {
		const [first, last] = [pieces[0] as RowRun, pieces.at(-1) as RowRun];
		const direction = directionOf(textOf(pieces));
		const ordered = direction === "rtl" ? pieces.reverse() : pieces;
		return { runs: ordered, start: first.start, end: last.end, em: last.em, direction };
	});
}

const lettersOf = (words: Word[]) => {
	const text = words.map(({ runs }) => textOf(runs)).join("");
	return { total: text.match(/\p{L}/gu)?.length ?? 0, rightToLeft: text.match(RIGHT_TO_LEFT)?.length ?? 0 };
};

/** Words in the order they read. Those of the other direction keep theirs while they follow one another. */
function inReadingOrder(words: Word[]): Word[] {
	const { total, rightToLeft } = lettersOf(words);
	const isRightToLeft = rightToLeft * 2 > total;
	const follows = (word: Word, previous: Word, first: Word) => {
		const gap = (word.start - previous.end) / word.em;
		if (!isRightToLeft) return first.direction === "rtl" && word.direction === "rtl" && gap < COLUMN_GAP;
		if (word.direction === "rtl" || first.direction === "rtl") return false;
		if (areTwoAmounts(textOf(previous.runs), textOf(word.runs))) return false;
		// "USD 12", or "1 234.50" and "(12.50)" drawn in pieces.
		return gap < (first.direction === "ltr" ? COLUMN_GAP : NUMBER_GAP);
	};
	const groups: Word[][] = [];
	for (const word of words) {
		const group = groups.at(-1);
		const [first, previous] = [group?.[0], group?.at(-1)];
		if (group && first && previous && follows(word, previous, first)) group.push(word);
		else groups.push([word]);
	}
	if (!isRightToLeft) return groups.flatMap((group) => group.reverse());
	return groups.reverse().flat();
}

export function readRow(runs: RowRun[]): { text: string; items: PdfTextItem[] } {
	const words = inReadingOrder(wordsOf(runs));
	const text = words.map((word) => textOf(word.runs)).join(" ");
	return {
		text: text.replace(/\s+/g, " ").trim(),
		items: words.flatMap((word) => word.runs.map(({ item }) => item)),
	};
}
