// The pieces of a row that go to one column each. Text alone can't always tell: "cuota 12 500,00" ends in 500,00 or in
// 12 500,00, and a dash between two amounts is of either. What the page doesn't settle stays whole, so the app sees all
// of it: an amount without its thousands, or with another's sign, would look right.
import type { PdfTextItem } from "./documents";
import { areTwoAmounts } from "./pdf-row-text";
import {
	hasOwnThousands,
	isAmount,
	isClosing,
	isDash,
	isFirstGroups,
	isLongNumber,
	isNextGroup,
	isNumber,
	isOpening,
	type Part,
} from "./pdf-table-numbers";

/** Text where it would be on a level page, and what it's a part of. */
export interface Placed extends PdfTextItem {
	of: PdfTextItem;
	part: Part;
	/** Never parted from what's before it. */
	isBound?: boolean;
}

// Shares of the text's height. Words of a cell are closer than PIECE_GAP, but an amount may be nearer the next column.
const PIECE_GAP = 0.8;
export const WORD_GAP = 0.12;
// Between groups of thousands. A space is half the height of OCR's boxes, which are only around the ink.
const GROUP_GAP = 0.65;
// How much nearer one side has to be than the other to belong to it.
const NEARER = 0.7;
const MOST_GROUPS = 6;

export const endOf = ({ x, width }: PdfTextItem) => x + width;
const textOf = (words: Placed[]) => words.map(({ text }) => text).join(" ");
const isNative = ({ of }: Placed) => of.source !== "ocr";
/** Words of one item: how far apart they are isn't known. */
const isSameItem = (one: Placed, other?: Placed) => one.of === other?.of;
const startsNumber = ({ text }: Placed) => isNumber(text) || isOpening(text) || isDash(text);

type Side = "before" | "after" | "both" | undefined;

/** The side a dash goes with, or both when nothing tells. */
function sideOfDash(dash: Placed, gaps: [number, number], before: Placed | undefined, after: Placed | undefined): Side {
	const [gapBefore, gapAfter] = gaps;
	const isBefore = before && gapBefore <= PIECE_GAP;
	const isAfter = after && gapAfter <= PIECE_GAP && startsNumber(after);
	const ofBefore = isBefore && isNumber(before.text) ? "before" : undefined;
	if (!isAfter) return ofBefore;
	if (!isBefore) return "after";
	const [isWithBefore, isWithAfter] = [isSameItem(dash, before), isSameItem(dash, after)];
	if (isWithBefore !== isWithAfter) return isWithAfter ? "after" : ofBefore;
	if (isWithBefore) return "both";
	if (gapAfter < gapBefore * NEARER) return "after";
	return gapBefore < gapAfter * NEARER ? ofBefore : "both";
}

function sideOf(word: Placed, gaps: [number, number], before: Placed | undefined, after: Placed | undefined): Side {
	if (isDash(word.text)) return sideOfDash(word, gaps, before, after);
	if (isOpening(word.text)) return after && gaps[1] <= PIECE_GAP && startsNumber(after) ? "after" : undefined;
	if (isClosing(word.text)) return before && gaps[0] <= PIECE_GAP && isNumber(before.text) ? "before" : undefined;
	return undefined;
}

/** A piece as it grows. Its `run` is the number it ends in so far, with its signs. */
interface Piece {
	words: Placed[];
	run: Placed[];
	/** Whether there's something before the run, how far, and the widest space in it. */
	hasText: boolean;
	gapBefore: number;
	gapInside: number;
	/** Whether the run has groups of thousands, and it could begin at any. */
	isSpaced?: boolean;
	/** What it ends in without a space. */
	touching: string;
}

const pieceOf = (word: Placed): Piece => {
	const run = startsNumber(word) ? [word] : [];
	return { words: [word], run, hasText: run.length === 0, gapBefore: 0, gapInside: 0, touching: word.text };
};

function bind(piece: Piece, word: Placed, gap: number) {
	word.isBound = true;
	piece.words.push(word);
	piece.run.push(word);
	piece.gapInside = Math.max(piece.gapInside, gap);
	piece.touching = word.text;
}

/** Whether a group of thousands after others is instead an amount after a number. */
function isOtherAmount({ run }: Piece, word: Placed, isMarked: boolean): boolean {
	// OCR loses marks, so there a space may be one. And what a sign or a currency starts is a single number.
	return isMarked && isAmount(word.text) && isNumber(run[0]?.text ?? "") && [...run, word].every(isNative);
}

/** Now that a spaced number after text is whole, parts them if the space before it is clearly the widest. */
function settle(pieces: Piece[]) {
	const piece = pieces.at(-1);
	const first = piece?.run[0];
	if (!piece?.hasText || !piece.isSpaced || !first) return;
	piece.isSpaced = false;
	const { words, run, gapBefore, gapInside } = piece;
	const isKnown = !isSameItem(first, words.at(-run.length - 1));
	const isOwn = isKnown && (run.every((word) => isSameItem(word, first)) || gapBefore * NEARER > gapInside);
	if (!isOwn) {
		first.isBound = true;
		return;
	}
	const own = words.splice(-run.length);
	pieces.push({ ...piece, words: own, run: own, hasText: false, gapBefore: 0 });
}

/** Whether a word starts a piece of its own. */
function isApart({ run, hasText, touching, words }: Piece, word: Placed, gap: number): boolean {
	const last = words.at(-1) as Placed;
	if (gap <= WORD_GAP && !isSameItem(word, last)) return areTwoAmounts(touching, word.text);
	if (isAmount(word.text)) return true;
	if (isAmount(last.text) || (!hasText && isAmount(textOf(run)))) return true;
	return !hasText && isLongNumber(last.text) && isLongNumber(word.text);
}

/** `isMarked` when the page's own amounts mark their thousands, so a space isn't one. */
export function piecesOf(row: Placed[], isMarked: boolean): Placed[][] {
	const gaps: number[] = [];
	let reach = Number.NEGATIVE_INFINITY;
	for (const word of row) {
		gaps.push((word.x - reach) / word.height);
		reach = Math.max(reach, endOf(word));
	}
	const sides = row.map((word, index) => {
		return sideOf(word, [gaps[index] ?? 0, gaps[index + 1] ?? 0], row[index - 1], row[index + 1]);
	});
	const pieces: Piece[] = [];
	for (const [index, word] of row.entries()) {
		let piece = pieces.at(-1);
		const gap = gaps[index] ?? 0;
		const side = sides[index];
		const sideBefore = sides[index - 1];
		if (piece && (side === "before" || side === "both" || sideBefore === "after" || sideBefore === "both")) {
			bind(piece, word, gap);
			// Neither amount is known to be without the dash.
			if (side === "both" || sideBefore === "both") piece.hasText = true;
			continue;
		}
		if (!piece || gap > PIECE_GAP || side === "after") {
			settle(pieces);
			pieces.push(pieceOf(word));
			continue;
		}
		const isGroup = gap <= GROUP_GAP && piece.run.length > 0 && piece.run.length < MOST_GROUPS;
		if (isGroup && isNextGroup(word.text) && isFirstGroups(textOf(piece.run))) {
			if (isOtherAmount(piece, word, isMarked)) {
				pieces.push(pieceOf(word));
				continue;
			}
			bind(piece, word, gap);
			piece.isSpaced = true;
			continue;
		}
		settle(pieces);
		piece = pieces.at(-1) as Piece;
		if (isApart(piece, word, gap)) {
			pieces.push(pieceOf(word));
			continue;
		}
		piece.words.push(word);
		piece.touching = gap <= WORD_GAP ? piece.touching + word.text : word.text;
		piece.run = isNumber(word.text) ? [word] : [];
		piece.hasText = true;
		piece.gapBefore = gap;
		piece.gapInside = 0;
	}
	settle(pieces);
	return pieces.map(({ words }) => words);
}

/** Whether amounts mark their thousands. A number like "1 250 000,00" says they don't, whatever else is on the page. */
export function areThousandsMarked(rows: Placed[][]): boolean {
	const isSpaced = (row: Placed[]) =>
		row.some(({ text }, index) => {
			const [second, third] = [row[index + 1]?.text ?? "", row[index + 2]?.text ?? ""];
			return isFirstGroups(text) && /^\p{Nd}{3}$/u.test(second) && isNextGroup(third);
		});
	return rows.some((row) => row.some(({ text }) => hasOwnThousands(text))) && !rows.some(isSpaced);
}
