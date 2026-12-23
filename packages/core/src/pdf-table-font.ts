// How wide the page's own text grows with each letter, which tells whether its font has one width for all of them. In
// such a font the width of any text is as many letters, less what the PDF adds after each, which PDF.js leaves out of
// the last.
import type { PdfTextItem } from "./documents";
import { median } from "./pdf-tilt";

// Marks are under 0.6 digits in other fonts, which is far more than these. But the "/" of a date in Verdana Bold is only
// 0.02 ems narrower than a digit.
const WIDE_MARK = 0.8;
const NEAR_NUMBER = 0.03;
const NEAR_WORD = 0.015;
const SAME_LETTER = 0.008;
const ENOUGH_LENGTHS = 3;
// Nothing longer is an amount.
const LONGEST = 24;
const LONGEST_GROUP = 4;
// A phone or a total may be in another font.
const MOST = 0.75;
const FEW = 0.25;
// What a PDF adds between letters, or takes, in letters.
const MOST_ADDED = 0.25;
const MOST_TAKEN = 0.05;

const DIGITS = /^\p{Nd}+$/u;
// Marks that are narrow in any other font: "$" is often as wide as a digit, and so is ",%" for two of them.
const MARKED_DIGITS = /^(?=.*[.,'’\s])\p{Nd}[\p{Nd}.,'’\s]*$/u;
const MARKS = /[.,'’\s]/g;
const DATES = /^\p{Nd}{1,4}(?:[/-]\p{Nd}{1,4}){1,2}$/u;
const LONG_WORDS = /^\p{L}{5,}$/u;

interface NativeText {
	text: string;
	letters: number;
	/** As a share of its height. */
	width: number;
}

/** Widths by number of letters. */
interface Line {
	letter: number;
	added: number;
}

const distanceTo = ({ letter, added }: Line, letters: number, width: number) =>
	Math.abs(letters * letter - added - width);

/** The line that most of the texts are on, so none of another font decides it. */
function lineOf(texts: NativeText[], reach: number): Line | undefined {
	const widths = new Map<number, number[]>();
	for (const { letters, width } of texts) {
		const same = widths.get(letters);
		if (same) same.push(width);
		else widths.set(letters, [width]);
	}
	const points = [...widths]
		.map(([letters, same]) => ({ letters, width: median(same), count: same.length }))
		.sort((one, other) => one.letters - other.letters);
	let best: { line: Line; count: number; span: number } | undefined;
	for (const [index, first] of points.entries()) {
		for (const last of points.slice(index + 1)) {
			const span = last.letters - first.letters;
			const letter = (last.width - first.width) / span;
			const line = { letter, added: letter * first.letters - first.width };
			if (line.added > letter * MOST_ADDED || line.added < -letter * MOST_TAKEN) continue;
			const near = points.filter(({ letters, width }) => distanceTo(line, letters, width) <= reach);
			const count = near.reduce((sum, point) => sum + point.count, 0);
			if (!best || count > best.count || (count === best.count && span > best.span)) best = { line, count, span };
		}
	}
	return best?.line;
}

const countLengths = (texts: NativeText[]) => new Set(texts.map(({ letters }) => letters)).size;

/** The line of the digits if the rest of the texts, which other fonts would have elsewhere, is on it too. */
function lineOfAll(digits: NativeText[], proof: NativeText[]): Line | undefined {
	if (proof.length === 0) return undefined;
	const hasMarks = MARKED_DIGITS.test(proof[0]?.text ?? "");
	// Longer ones are phones and accounts, in any font.
	const short = digits.filter(({ letters }) => letters <= LONGEST_GROUP);
	const ownLine = countLengths(short) > 1 ? lineOf(short, NEAR_WORD) : undefined;
	const all = [...digits, ...proof];
	// Any two lengths are on a line. Words prove more against digits alone, if there are enough of them.
	const line =
		!hasMarks && ownLine ? ownLine : countLengths(all) < ENOUGH_LENGTHS ? undefined : lineOf(all, NEAR_NUMBER);
	// Quantities may be in the regular of a bold font.
	if (!line || (ownLine && Math.abs(ownLine.letter - line.letter) > SAME_LETTER)) return undefined;
	const digit = median(digits.map(({ width, letters }) => width / letters));
	const isAlike = ({ text, letters, width }: NativeText) => {
		const marks = text.match(MARKS)?.length ?? 0;
		if (marks > 0 && letters * digit - width > marks * digit * (1 - WIDE_MARK)) return false;
		return distanceTo(line, letters, width) <= (marks > 0 ? NEAR_NUMBER : NEAR_WORD);
	};
	const areMostAlike = (texts: NativeText[]) => texts.filter(isAlike).length >= texts.length * MOST;
	return areMostAlike(digits) && areMostAlike(proof) ? line : undefined;
}

/**
 * How far apart a space leaves two of the page's own numbers in a font with one width for every letter, as a share of
 * their height, or 0 when it has several.
 */
export function monospacedGapOf(items: PdfTextItem[]): number {
	const texts = items
		.filter(({ text }) => text.length <= LONGEST)
		.map(({ text, width, height }): NativeText => ({ text, letters: text.length, width: width / (height || 1) }));
	const digits = texts.filter(({ text }) => DIGITS.test(text));
	if (digits.length === 0) return 0;
	const marked = texts.filter(({ text }) => MARKED_DIGITS.test(text));
	// Digits have one width in most fonts. Marks don't have it in any other, and words and dates only by chance.
	const areMarksFew = marked.length < digits.length * FEW;
	const words = areMarksFew ? texts.filter(({ text }) => LONG_WORDS.test(text) || DATES.test(text)) : [];
	const line = lineOfAll(digits, marked) ?? lineOfAll(digits, words);
	return line ? line.letter + Math.max(0, line.added) : 0;
}
