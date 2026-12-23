// The pieces of a row that go to one column each. Text alone can't always tell: "cuota 12 500,00" ends in 500,00 or in
// 12 500,00, and a dash between two amounts is of either. What the page doesn't settle stays whole, so the app sees all
// of it: an amount without its thousands, or with another's sign, would look right.
import type { PdfTextItem } from "./documents";
import { areTwoAmounts } from "./pdf-row-text";
import {
	isAmount,
	isClosing,
	isDash,
	isFirstGroups,
	isFirstGroupsOfOcr,
	isLongNumber,
	isNextGroup,
	isNumber,
	isOpening,
	type Part,
} from "./pdf-table-numbers";
import type { Spacing } from "./pdf-table-spacing";

/** Text where it would be on a level page, and what it's a part of. */
export interface Placed extends PdfTextItem {
	of: PdfTextItem;
	part: Part;
	/** Never parted from what's before it. */
	isBound?: boolean;
}

// Of the text's height: less than this isn't a space.
export const WORD_GAP = 0.12;
// Before a mark that OCR gave as the start of a word.
const CUT_GAP = 0.5;
// PDF.js gives as one text what is closer than 0.6 ems, so numbers of two texts are only one when a font changes.
const NATIVE_GROUP = 0.61;
// Except in fonts where a space, as wide as any letter, is wider than that.
const NATIVE_LETTER = 1.05;
// How much nearer one side has to be than the other to belong to it.
export const NEARER = 0.7;
const MOST_GROUPS = 6;

export const endOf = ({ x, width }: PdfTextItem) => x + width;
const textOf = (words: Placed[]) => words.map(({ text }) => text).join(" ");
const isNative = ({ of }: Placed) => of.source !== "ocr";
const letterOf = ({ of }: Placed) => of.width / (of.height || 1) / of.text.length;
/** Texts of the page itself that are farther than what could be a space. */
function areFarTexts(one: Placed, other: Placed, gap: number): boolean {
	if (!isNative(one) || !isNative(other) || isSameItem(one, other)) return false;
	return gap > Math.max(NATIVE_GROUP, NATIVE_LETTER * letterOf(one), NATIVE_LETTER * letterOf(other));
}
/** Words of one item: how far apart they are isn't known. */
const isSameItem = (one: Placed, other?: Placed) => one.of === other?.of;
const startsNumber = ({ text }: Placed) => isNumber(text) || isOpening(text) || isDash(text);

type Side = "before" | "after" | "both" | undefined;

/** How far a word is from the ones beside it, which aren't there when they're too far. */
interface Sides {
	before?: Placed;
	after?: Placed;
	gapBefore: number;
	gapAfter: number;
}

/** The side a dash or a currency goes with, or both when nothing tells. */
function nearerSide(word: Placed, { before, after, gapBefore, gapAfter }: Sides): Side {
	const ofBefore = before && isNumber(before.text) ? "before" : undefined;
	if (!after || !startsNumber(after)) return ofBefore;
	if (!before) return "after";
	// "$ - 12,50": what a currency has after is its amount. But "$ -" is all there is when another follows.
	if (isOpening(before.text)) return isOpening(after.text) ? undefined : "after";
	const [isWithBefore, isWithAfter] = [isSameItem(word, before), isSameItem(word, after)];
	if (isWithBefore !== isWithAfter) return isWithAfter ? "after" : ofBefore;
	if (isWithBefore) return "both";
	if (gapAfter < gapBefore * NEARER) return "after";
	return gapBefore < gapAfter * NEARER ? ofBefore : "both";
}

function sideOf(word: Placed, sides: Sides): Side {
	const { before, after } = sides;
	if (isDash(word.text)) return nearerSide(word, sides);
	if (isClosing(word.text)) return before && isNumber(before.text) ? "before" : undefined;
	if (!isOpening(word.text)) return undefined;
	// "101,00 USD 401.000,00". After anything else, a currency is of the number that follows.
	if (before && isAmount(before.text) && word.text !== "(") return nearerSide(word, sides);
	return after && startsNumber(after) ? "after" : undefined;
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

function isGroupOf({ run }: Piece, word: Placed, gap: number, { group, longGroup }: Spacing): boolean {
	if (gap > group || run.length === 0 || run.length >= MOST_GROUPS || !isNextGroup(word.text)) return false;
	if (areFarTexts(run.at(-1) as Placed, word, gap)) return false;
	const groups = textOf(run);
	return isFirstGroups(groups) || (!isNative(word) && gap <= longGroup && isFirstGroupsOfOcr(groups));
}

/** Whether a word goes on with a number that OCR cut at a mark: "503 060," and "31", or "457" and ".533,87". */
function isEndingOf({ run }: Piece, word: Placed, gap: number, pieceGap: number): boolean {
	if (isNative(word) || gap > pieceGap) return false;
	const last = run.at(-1)?.text ?? "";
	if (/^\p{Nd}{1,3}$/u.test(word.text)) return /\p{Nd}[.,\u066b]$/u.test(last);
	return gap <= CUT_GAP && /^[.,\u066b]\p{Nd}{2,3}(?!\p{Nd})/u.test(word.text) && /\p{Nd}$/u.test(last);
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
	if (!piece?.hasText || !piece.isSpaced || !first || first.isBound) return;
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
	if (isNumber(last.text) && isNumber(word.text) && areFarTexts(last, word, gap)) return true;
	if (isAmount(last.text) || (!hasText && isAmount(textOf(run)))) return true;
	return !hasText && isLongNumber(last.text) && isLongNumber(word.text);
}

export function piecesOf(row: Placed[], spacing: Spacing): Placed[][] {
	const { piece: pieceGap, sign: signGap, isMarked, emptyCells } = spacing;
	const gaps: number[] = [];
	let reach = Number.NEGATIVE_INFINITY;
	for (const [index, word] of row.entries()) {
		// A dash is only as high as its line.
		gaps.push((word.x - reach) / Math.max(word.height, row[index - 1]?.height ?? 0));
		reach = Math.max(reach, endOf(word));
	}
	const sides = row.map((word, index) => {
		if (emptyCells.has(word)) return undefined;
		const [gapBefore = 0, gapAfter = 0] = [gaps[index], gaps[index + 1]];
		return sideOf(word, {
			before: gapBefore <= pieceGap ? row[index - 1] : undefined,
			after: gapAfter <= (isDash(word.text) ? signGap : pieceGap) ? row[index + 1] : undefined,
			gapBefore,
			gapAfter,
		});
	});
	const pieces: Piece[] = [];
	for (const [index, word] of row.entries()) {
		let piece = pieces.at(-1);
		const gap = gaps[index] ?? 0;
		const side = sides[index];
		const sideBefore = sides[index - 1];
		const before = row[index - 1];
		if (emptyCells.has(word) || (before && emptyCells.has(before))) {
			settle(pieces);
			pieces.push(pieceOf(word));
			continue;
		}
		if (piece && (side === "before" || side === "both" || sideBefore === "after" || sideBefore === "both")) {
			bind(piece, word, gap);
			if (side === "both" || sideBefore === "both") {
				// Neither number is known to be without this, and the next one starts here.
				piece.hasText = true;
				piece.run = [word];
			}
			continue;
		}
		if (piece && side !== "after" && isGroupOf(piece, word, gap, spacing)) {
			if (isOtherAmount(piece, word, isMarked)) {
				pieces.push(pieceOf(word));
				continue;
			}
			bind(piece, word, gap);
			piece.isSpaced = true;
			continue;
		}
		if (piece && isEndingOf(piece, word, gap, pieceGap)) {
			bind(piece, word, gap);
			continue;
		}
		if (!piece || gap > pieceGap || side === "after") {
			settle(pieces);
			pieces.push(pieceOf(word));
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
