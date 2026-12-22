// How the page itself writes: what it puts between thousands, and how wide its spaces are. Both decide whether "12" and
// "500,00" are a number or two.
import { isFirstGroups, isMarkedAmount, isNextGroup } from "./pdf-table-numbers";
import type { Placed } from "./pdf-table-pieces";
import { median } from "./pdf-tilt";

/** Distances between words, as shares of the text's height. */
export interface Spacing {
	/** Words of a cell are closer than this, but an amount may be nearer the next column. */
	piece: number;
	/** Between groups of thousands. */
	group: number;
	/** Headers of two columns can be closer than two pieces, though not as close as two words. */
	header: number;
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
const ENOUGH_WORDS = 3;
// Of a letter's width: how far words are from having the same for every letter. Measured on scans: up to 0.13 in
// monospaced fonts, and over 0.75 in others.
const SAME_WIDTH = 0.3;
const MOST_WORDS = 0.75;
// Times the usual distance. Misread words have letters too many or too few.
const OUTLIER = 3;

type Point = readonly [letters: number, width: number];

/** The line through the points. */
function lineOf(points: Point[]): { slope: number; start: number } {
	const meanX = points.reduce((sum, [x]) => sum + x, 0) / points.length;
	const meanY = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
	const variance = points.reduce((sum, [x]) => sum + (x - meanX) ** 2, 0);
	const covariance = points.reduce((sum, [x, y]) => sum + (x - meanX) * (y - meanY), 0);
	const slope = variance === 0 ? 0 : covariance / variance;
	return { slope, start: meanY - slope * meanX };
}

/**
 * The width of a letter, as a share of the text's height, when a scan's font has only one. Numbers give it, since they
 * are in the table's own size, and words tell whether their letters have it too.
 */
function letterWidthOf(rows: Placed[][]): number | undefined {
	const scanned = rows.flat().filter(({ of }) => of.source === "ocr");
	const pointsOf = (expression: RegExp): Point[] =>
		scanned.filter(({ text }) => expression.test(text)).map(({ text, width }) => [text.length, width]);
	const isFigure = /^\p{Nd}[\p{Nd}.,'’/-]*$/u;
	const numbers = pointsOf(isFigure);
	const words = pointsOf(/^\p{L}{3,}$/u);
	if (numbers.length < ENOUGH_NUMBERS || words.length < ENOUGH_WORDS) return undefined;
	const rough = lineOf(numbers);
	const distanceTo =
		({ slope, start }: typeof rough) =>
		([letters, width]: Point) =>
			Math.abs(width - start - slope * letters);
	const farthest = OUTLIER * median(numbers.map(distanceTo(rough)));
	const line = lineOf(numbers.filter((point) => distanceTo(rough)(point) <= farthest));
	if (line.slope <= 0) return undefined;
	const distances = words.map(distanceTo(line)).sort((one, other) => one - other);
	const most = distances[Math.floor(distances.length * MOST_WORDS)] ?? 0;
	const height = median(scanned.filter(({ text }) => isFigure.test(text)).map((word) => word.height));
	return most <= line.slope * SAME_WIDTH ? line.slope / height : undefined;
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
	const letter = letterWidthOf(rows) ?? 0;
	return {
		piece: Math.max(USUAL.piece, MONOSPACED.piece * letter),
		group: Math.max(isMarked ? MARKED_GROUP : USUAL.group, MONOSPACED.group * letter),
		header: Math.max(USUAL.header, MONOSPACED.header * letter),
		isMarked,
	};
}
