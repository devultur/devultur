// How the page itself writes: what it puts between thousands, and how wide its spaces are. Both decide whether "12" and
// "500,00" are a number or two.
import { isDash, isFirstGroups, isMarkedAmount, isNextGroup, isNumber } from "./pdf-table-numbers";
import { endOf, type Placed } from "./pdf-table-pieces";
import { median } from "./pdf-tilt";

/** Distances between words, as shares of the text's height. */
export interface Spacing {
	/** Words of a cell are closer than this, but an amount may be nearer the next column. */
	piece: number;
	/** Between groups of thousands. */
	group: number;
	/** Headers of two columns can be closer than two pieces, though not as close as two words. */
	header: number;
	/** Between a minus sign and its number. */
	sign: number;
	/** The page's amounts mark their thousands, so a space isn't one. */
	isMarked: boolean;
}

// A space is half the height of OCR's boxes, which are only around the ink, and nearly all of it beside a "1".
const USUAL = { piece: 0.8, group: 0.9, header: 0.6 };
// When a group is only one that lost its mark, which is no wider than a space.
const MARKED_GROUP = 0.65;
// In widths of a letter, for fonts where a space is as wide as one. Two of them are between columns.
const MONOSPACED = { piece: 1.65, group: 1.65, header: 1.6 };
const ENOUGH_NUMBERS = 6;
// How wide marks are, in digits. Measured on scans of six fonts: from 0.87 in monospaced ones, up to 0.59 in others.
const WIDE_MARK = 0.66;
// Under this, digits and marks go up together and there's no telling how wide each is.
const INDEPENDENT = 0.05;
// When numbers don't tell, words do: how far they are from having the same width for every letter, in letters.
const ENOUGH_WORDS = 3;
const SAME_WIDTH = 0.3;
const MOST = 0.75;
// In heights of the text.
const FARTHEST_SIGN = 1.7;
const SAME_GAP = 0.25;
const ENOUGH_SIGNS = 3;
// Times the usual distance. Misread numbers have digits too many or too few.
const OUTLIER = 3;
// Of a digit's width: no scan is as good.
const EXACT = 0.02;

const FIGURE = /^\p{Nd}[\p{Nd}.,'’/-]*$/u;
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

/** The width of a letter, as a share of the text's height, when a scan's font has only one. */
function letterWidthOf(rows: Placed[][]): number | undefined {
	const scanned = rows.flat().filter(({ of }) => of.source === "ocr");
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
	const isMonospaced =
		mark === undefined ? words.length >= ENOUGH_WORDS && farWord <= digit * SAME_WIDTH : mark >= digit * WIDE_MARK;
	// Marks reach lower, so the shortest are nearer the height of digits.
	const heights = figures.map((word) => word.height).sort((one, other) => one - other);
	return isMonospaced ? digit / (heights[heights.length >> 2] ?? 1) : undefined;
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

/**
 * How far minus signs are from their numbers, if they're apart. A sign is always as far, while the dash of an empty cell
 * is nearer or farther depending on how long the next one is.
 */
function signGapOf(rows: Placed[][]): number {
	const gaps = rows.flatMap((row) =>
		row.flatMap((word, index) => {
			const next = row[index + 1];
			if (!next || word.of.source !== "ocr" || !isDash(word.text) || !isNumber(next.text)) return [];
			const gap = (next.x - endOf(word)) / next.height;
			return gap <= FARTHEST_SIGN ? [gap] : [];
		}),
	);
	const usual = median(gaps);
	const alike = gaps.filter((gap) => Math.abs(gap - usual) <= SAME_GAP);
	return gaps.length >= ENOUGH_SIGNS && alike.length >= gaps.length * MOST ? usual + SAME_GAP : 0;
}

export function spacingOf(rows: Placed[][]): Spacing {
	const isMarked = areThousandsMarked(rows);
	const letter = letterWidthOf(rows) ?? 0;
	const piece = Math.max(USUAL.piece, MONOSPACED.piece * letter);
	return {
		piece,
		sign: Math.max(piece, signGapOf(rows)),
		group: Math.max(isMarked ? MARKED_GROUP : USUAL.group, MONOSPACED.group * letter),
		header: Math.max(USUAL.header, MONOSPACED.header * letter),
		isMarked,
	};
}
