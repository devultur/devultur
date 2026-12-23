// How the page itself writes: what it puts between thousands, and how wide its spaces are. Both decide whether "12" and
// "500,00" are a number or two.

import { dashesOf } from "./pdf-table-dashes";
import { isFirstGroups, isMarkedAmount, isNextGroup } from "./pdf-table-numbers";
import type { Placed } from "./pdf-table-pieces";
import { median } from "./pdf-tilt";

/** Distances between words, as shares of the text's height. */
export interface Spacing {
	/** Words of a cell are closer than this, but an amount may be nearer the next column. */
	piece: number;
	/** Between groups of thousands. */
	group: number;
	/** The most a space is between two texts of the page itself. */
	text: number;
	/** Headers of two columns can be closer than two pieces, though not as close as two words. */
	header: number;
	/** Between a minus sign and its number. */
	sign: number;
	/** The same after a group of more than three digits, which may be two that OCR put together. */
	longGroup: number;
	/** The page's amounts mark their thousands, so a space isn't one. */
	isMarked: boolean;
	/** Dashes that say a cell has nothing. */
	emptyCells: Set<Placed>;
	/** The ones that are where amounts of other rows end. */
	amountPlaces: Set<Placed>;
}

// A space is half the height of OCR's boxes, which are only around the ink, and nearly all of it beside a "1".
const USUAL = { piece: 0.8, group: 0.9, header: 0.6 };
// When a group is only one that lost its mark, which is no wider than a space.
const MARKED_GROUP = 0.65;
// In widths of a letter, for fonts where a space is as wide as one. Two of them are between columns.
// Beside a dash, which has more around it in a monospaced font.
const SPACE = 0.6;
const LETTER_SPACE = 1.65;
// PDF.js gives as one text what is closer than 0.6 ems, which only a space of a wide monospaced font isn't.
const TEXT_GAP = 0.61;
const TEXT_SPACE = 1.05;
// When there's no telling the font: the widest space of the narrowest monospaced one.
const UNKNOWN_GROUP = 1.5;
const MONOSPACED = { piece: 1.65, group: 1.65, header: 1.6 };
const ENOUGH_NUMBERS = 6;
// How wide marks are, in digits. Measured on scans of six fonts: from 0.87 in monospaced ones, up to 0.59 in others.
const WIDE_MARK = 0.66;
// With fewer numbers than these, only narrower ones than this are of another font.
const SURE_NUMBERS = 40;
const NARROW_MARK = 0.4;
// Under this, digits and marks go up together and there's no telling how wide each is.
const INDEPENDENT = 0.05;
// When numbers don't tell, words do: how far they are from having the same width for every letter, in letters.
const ENOUGH_WORDS = 3;
const SAME_WIDTH = 0.3;
const MOST = 0.75;
// Times the usual distance. Misread numbers have digits too many or too few.
const OUTLIER = 3;
// Of a digit's width: no scan is as good.
const EXACT = 0.02;
// Of the page's own text, whose widths are exact but for rounding. Marks are under 0.6 digits in other fonts, which is
// far more than that. But the "/" of a date in Verdana Bold is only 0.02 ems narrower than a digit.
const WIDE_NATIVE_MARK = 0.8;
const NEAR_NUMBER = 0.03;
const NEAR_WORD = 0.015;
const ENOUGH_LENGTHS = 3;
// What a PDF adds between letters, or takes, in letters.
const MOST_ADDED = 0.25;
const MOST_TAKEN = 0.05;

// Amounts and groups of thousands. Dates have digits and marks in a fixed proportion, which hides how wide each is, and
// other numbers may be of a notice in another font.
const FIGURE = /^\p{Nd}{1,3}(?:[.,'’]\p{Nd}{3})*(?:[.,]\p{Nd}{2})?$/u;
const DIGITS = /^\p{Nd}+$/u;
// Marks that are narrow in any other font: "$" is often as wide as a digit, and so is ",%" for two of them.
const MARKED_DIGITS = /^(?=.*[.,'’\s])\p{Nd}[\p{Nd}.,'’\s]*$/u;
const MARKS = /[.,'’\s]/g;
const DATES = /^\p{Nd}{1,4}(?:[/-]\p{Nd}{1,4}){1,2}$/u;
const LONG_WORDS = /^\p{L}{5,}$/u;
const LETTERS = /^\p{L}{3,}$/u;

interface Sample {
	digits: number;
	marks: number;
	width: number;
}

interface Widths {
	digit: number;
	/** Undefined when the numbers don't tell. */
	mark?: number;
	/** What boxes have besides, or lack. */
	edges: number;
}

const meanOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The widths that explain the numbers best. */
function widthsOf(samples: Sample[]): Widths {
	const [digits, marks, widths] = [
		samples.map((sample) => sample.digits),
		samples.map((sample) => sample.marks),
		samples.map((sample) => sample.width),
	];
	const covariance = (some: number[], others: number[]) =>
		meanOf(some.map((value, index) => value * (others[index] ?? 0))) - meanOf(some) * meanOf(others);
	const [digitsVary, marksVary, both] = [
		covariance(digits, digits),
		covariance(marks, marks),
		covariance(digits, marks),
	];
	const [digitsWiden, marksWiden] = [covariance(digits, widths), covariance(marks, widths)];
	const determinant = digitsVary * marksVary - both * both;
	if (determinant <= INDEPENDENT * digitsVary * marksVary) {
		const letters = samples.map((sample) => sample.digits + sample.marks);
		const vary = covariance(letters, letters);
		const digit = vary > 0 ? covariance(letters, widths) / vary : 0;
		return { digit, edges: meanOf(widths) - digit * meanOf(letters) };
	}
	const digit = (digitsWiden * marksVary - marksWiden * both) / determinant;
	const mark = (marksWiden * digitsVary - digitsWiden * both) / determinant;
	return { digit, mark, edges: meanOf(widths) - digit * meanOf(digits) - mark * meanOf(marks) };
}

/**
 * The width of a letter, as a share of the text's height, when a scan's font has only one: 0 when it has several, and
 * undefined when there's no telling.
 */
function letterWidthOf(rows: Placed[][]): number | undefined {
	const scanned = rows.flat().filter(({ of }) => of.source === "ocr");
	if (scanned.length === 0) return 0;
	const figures = scanned.filter(({ text }) => FIGURE.test(text));
	if (figures.length < ENOUGH_NUMBERS) return undefined;
	const samples = figures.map(({ text, width }): Sample => {
		const digits = text.match(/\p{Nd}/gu)?.length ?? 0;
		return { digits, marks: text.length - digits, width };
	});
	const distanceTo =
		({ digit, mark = digit, edges }: Widths) =>
		({ digits, marks, width }: Sample) =>
			Math.abs(width - edges - digits * digit - marks * mark);
	const first = widthsOf(samples);
	const rough = distanceTo(first);
	const farthest = OUTLIER * Math.max(median(samples.map(rough)), first.digit * EXACT);
	const widths = widthsOf(samples.filter((sample) => rough(sample) <= farthest));
	const { digit, mark } = widths;
	if (digit <= 0) return undefined;
	const words = scanned
		.filter(({ text }) => LETTERS.test(text))
		.map(({ text, width }) => distanceTo(widths)({ digits: text.length, marks: 0, width }))
		.sort((one, other) => one - other);
	const farWord = words[Math.floor(words.length * MOST)] ?? 0;
	// Words that don't fit may be of a notice in another font.
	const areWordsAlike = words.length >= ENOUGH_WORDS && farWord <= digit * SAME_WIDTH;
	if (mark === undefined && !areWordsAlike) return undefined;
	if (mark !== undefined && mark < digit * WIDE_MARK && !areWordsAlike) {
		return figures.length < SURE_NUMBERS && mark > digit * NARROW_MARK ? undefined : 0;
	}
	// Marks reach lower, so the shortest are nearer the height of digits.
	const heights = figures.map((word) => word.height).sort((one, other) => one - other);
	return digit / (heights[heights.length >> 2] ?? 1);
}

interface NativeText {
	text: string;
	letters: number;
	/** As a share of its height. */
	width: number;
}

/** The median width of the texts with as many letters. */
function widthOfThose(letters: number, texts: NativeText[]): number {
	return median(texts.filter((text) => text.letters === letters).map(({ width }) => width));
}

/**
 * How far apart a space leaves two of the page's own numbers when their font has one width for every letter, as a share
 * of their height, or 0. In such a font the width of any text is as many letters, less what the PDF adds after each.
 */
function nativeSpaceOf(rows: Placed[][]): number {
	const items = [...new Set(rows.flat().map(({ of }) => of))].filter(({ source }) => source !== "ocr");
	const texts = items.map(({ text, width, height }): NativeText => {
		return { text, letters: text.length, width: width / (height || 1) };
	});
	const digits = texts.filter(({ text }) => DIGITS.test(text));
	const marked = texts.filter(({ text }) => MARKED_DIGITS.test(text));
	// Digits have one width in most fonts. Marks don't have it in any other, and words and dates only by chance.
	const words = texts.filter(({ text }) => LONG_WORDS.test(text) || DATES.test(text));
	const proof = marked.length > 0 ? marked : words;
	if (digits.length === 0 || proof.length === 0) return 0;

	const lengthsOf = (some: NativeText[]) => new Set(some.map(({ letters }) => letters));
	const all = [...digits, ...proof];
	// Any two lengths are on a line. Words prove more against digits alone, if there are enough of them.
	const measured = marked.length === 0 && lengthsOf(digits).size > 1 ? digits : all;
	if (measured === all && lengthsOf(all).size < ENOUGH_LENGTHS) return 0;
	const [least, most] = [Math.min(...lengthsOf(measured)), Math.max(...lengthsOf(measured))];
	const letter = (widthOfThose(most, measured) - widthOfThose(least, measured)) / (most - least);
	const added = letter * least - widthOfThose(least, measured);
	if (added > letter * MOST_ADDED || added < -letter * MOST_TAKEN) return 0;
	const digit = median(digits.map(({ width, letters }) => width / letters));
	const isAlike = ({ text, letters, width }: NativeText) => {
		const marks = text.match(MARKS)?.length ?? 0;
		if (marks > 0 && letters * digit - width > marks * digit * (1 - WIDE_NATIVE_MARK)) return false;
		return Math.abs(letters * letter - added - width) <= (marks > 0 ? NEAR_NUMBER : NEAR_WORD);
	};
	return proof.filter(isAlike).length >= proof.length * MOST ? letter + Math.max(0, added) : 0;
}

/** Whole texts only: what a description says is about something else. "12 500,00" is as good as "1.250,00". */
function areThousandsMarked(rows: Placed[][]): boolean {
	const isWhole = ({ part }: Placed) => part.from === 0 && part.to === 1;
	const isSpaced = (row: Placed[]) =>
		row.some((word, index) => {
			const [next, last] = [row[index + 1], row[index + 2]];
			if (!next || !isFirstGroups(word.text) || !isNextGroup(next.text)) return false;
			// In one text, or clear by itself: "1 250 000,00".
			return (
				(word.of === next.of && word.part.from === 0) || (/^\p{Nd}+$/u.test(next.text) && isNextGroup(last?.text ?? ""))
			);
		});
	return rows.some((row) => row.some((word) => isWhole(word) && isMarkedAmount(word.text))) && !rows.some(isSpaced);
}

export function spacingOf(rows: Placed[][]): Spacing {
	const isMarked = areThousandsMarked(rows);
	const known = letterWidthOf(rows);
	const letter = known ?? 0;
	const { emptyCells, amountPlaces, signGap } = dashesOf(rows, Math.max(SPACE, letter * LETTER_SPACE));
	const piece = Math.max(USUAL.piece, MONOSPACED.piece * letter);
	const groupOf = (usual: number) => Math.max(isMarked ? MARKED_GROUP : usual, MONOSPACED.group * letter);
	return {
		piece,
		sign: Math.max(piece, signGap),
		group: groupOf(known === undefined ? UNKNOWN_GROUP : USUAL.group),
		longGroup: groupOf(USUAL.group),
		text: Math.max(TEXT_GAP, TEXT_SPACE * nativeSpaceOf(rows)),
		header: Math.max(USUAL.header, MONOSPACED.header * letter),
		isMarked,
		emptyCells,
		amountPlaces,
	};
}
