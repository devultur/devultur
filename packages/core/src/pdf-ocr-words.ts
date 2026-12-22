// OCR words as runs of the page. An engine gives a box around each word's ink, so one with a "p" reaches lower than its
// neighbor and one without tall letters is shorter. Runs share a row by baseline and size, which here are the row's own.
import type { PdfBox } from "./documents";
import type { PlacedRun } from "./pdf-lines";
import type { PdfOcrWord } from "./pdf-ocr";

type Rotation = NonNullable<PdfOcrWord["rotation"]>;
type Axis = readonly [x: number, y: number];

interface Placed {
	word: PdfOcrWord;
	/** Along the way it reads, and across it, down from the top. */
	start: number;
	end: number;
	middle: number;
	height: number;
}

// The way text reads on a page that has to be turned this far clockwise.
const READING: Record<Rotation, Axis> = { 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] };
// Shares of the height. Words this close are level enough on any tilted page to be told of one row, and say how tilted.
const PHRASE_GAP = 3;
const OVERLAP = 0.5;
const MIN_PAIRS = 3;
// How much of the shorter word's height two words of a row share, at least. A word that two rows may claim, one nearly
// as much as the other, stays on its own: an amount on the wrong row is worse than one on none.
const SHARED_HEIGHT = 0.4;
const RIVAL = 0.6;

const median = (values: number[]) => [...values].sort((one, other) => one - other)[values.length >> 1] ?? 0;

function measure(word: PdfOcrWord, [x, y]: Axis): Placed {
	const along = [word.x * x + word.y * y, (word.x + word.width) * x + (word.y + word.height) * y] as const;
	const across = [word.y * x - word.x * y, (word.y + word.height) * x - (word.x + word.width) * y] as const;
	return {
		word,
		start: Math.min(...along),
		end: Math.max(...along),
		middle: (across[0] + across[1]) / 2,
		height: Math.abs(across[1] - across[0]),
	};
}

/** Of the shorter one's height, how much of it the other is level with. */
function shareOf(one: Placed, other: Placed): number {
	const reach = (one.height + other.height) / 2 - Math.abs(one.middle - other.middle);
	return Math.min(1, reach / Math.min(one.height, other.height));
}

/** Things by their height on the page, to look only at those near a word. */
class Shelves<T> {
	readonly #shelves = new Map<number, T[]>();
	readonly #size: number;
	constructor(size: number) {
		this.#size = size || 1;
	}
	#shelfOf(middle: number) {
		const index = Math.floor(middle / this.#size);
		const shelf = this.#shelves.get(index) ?? [];
		this.#shelves.set(index, shelf);
		return shelf;
	}
	add(middle: number, thing: T) {
		this.#shelfOf(middle).push(thing);
	}
	remove(middle: number, thing: T) {
		const shelf = this.#shelfOf(middle);
		shelf.splice(shelf.indexOf(thing), 1);
	}
	near(middle: number): T[] {
		return [-2, -1, 0, 1, 2].flatMap((offset) => this.#shelves.get(Math.floor(middle / this.#size) + offset) ?? []);
	}
}

/**
 * How much the rows go down for each step along them. Told by words next to each other: over a wide gap, the row a word
 * is level with may be the next one.
 */
function slopeOf(words: Placed[], height: number): number {
	const slopes: number[] = [];
	const open = new Shelves<Placed>(height);
	for (const word of words) {
		const previous = open.near(word.middle).filter((other) => word.start - other.end < height * PHRASE_GAP);
		const [nearest] = previous
			.filter((other) => word.start > other.end - height / 2 && shareOf(other, word) > OVERLAP)
			.sort((one, other) => other.end - one.end);
		if (nearest) {
			const step = (word.start + word.end - nearest.start - nearest.end) / 2;
			slopes.push((word.middle - nearest.middle) / step);
			open.remove(nearest.middle, nearest);
		}
		open.add(word.middle, word);
	}
	return slopes.length < MIN_PAIRS ? 0 : median(slopes);
}

interface Row {
	words: Placed[];
	last: Placed;
}

function rowsOf(words: Placed[], height: number): Placed[][] {
	const rows: Row[] = [];
	const shelves = new Shelves<Row>(height);
	for (const word of words) {
		const [best, rival] = shelves
			.near(word.middle)
			.filter(({ last }) => word.start > last.end - Math.min(last.height, word.height) / 2)
			.map((row) => ({ row, share: shareOf(row.last, word) }))
			.sort((one, other) => other.share - one.share);
		if (best && best.share > SHARED_HEIGHT && (rival?.share ?? 0) < best.share * RIVAL) {
			shelves.remove(best.row.last.middle, best.row);
			best.row.words.push(word);
			best.row.last = word;
			shelves.add(word.middle, best.row);
			continue;
		}
		const row = { words: [word], last: word };
		rows.push(row);
		shelves.add(word.middle, row);
	}
	return rows.map((row) => row.words);
}

function placeTurned(words: PdfOcrWord[], rotation: Rotation, scale: number): PlacedRun[] {
	const reading = READING[rotation];
	const [x, y] = reading;
	const measured = words.map((word) => measure(word, reading)).sort((one, other) => one.start - other.start);
	const height = median(measured.map((word) => word.height));
	const slope = slopeOf(measured, height);
	// Leveled around the middle, so OCR rows stay near native ones.
	const pivot = median(measured.map(({ start, end }) => (start + end) / 2));
	const leveled = measured.map((word) => ({
		...word,
		middle: word.middle - slope * ((word.start + word.end) / 2 - pivot),
	}));
	return rowsOf(leveled, height).flatMap((row) => {
		const baseline = median(row.map((word) => word.middle + word.height / 2));
		const size = median(row.map((word) => word.height)) / scale;
		return row.map(({ word, start, end }): PlacedRun => {
			const box: PdfBox = {
				x: word.x / scale,
				y: word.y / scale,
				width: word.width / scale,
				height: word.height / scale,
			};
			const { text, confidence } = word;
			return {
				item: { ...box, text, direction: "ltr", source: "ocr", ...(confidence === undefined ? {} : { confidence }) },
				origin: [(start * x - baseline * y) / scale, (start * y + baseline * x) / scale],
				reading,
				length: (end - start) / scale,
				size,
				em: size,
			};
		});
	});
}

/** `scale` is the image's pixels per point. */
export function placeWords(words: readonly PdfOcrWord[], scale: number): PlacedRun[] {
	const byRotation = new Map<Rotation, PdfOcrWord[]>();
	for (const word of words) {
		const group = byRotation.get(word.rotation ?? 0);
		if (group) group.push(word);
		else byRotation.set(word.rotation ?? 0, [word]);
	}
	return [...byRotation].flatMap(([rotation, turned]) => placeTurned(turned, rotation, scale));
}
