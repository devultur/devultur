// OCR words as runs of the page. An engine gives a box around each word's ink, so one with a "p" reaches lower than its
// neighbor and one without tall letters is shorter. Runs share a row by baseline and size, which here are the row's own.
import type { PdfBox } from "./documents";
import type { PlacedRun } from "./pdf-lines";
import type { PdfOcrWord } from "./pdf-ocr";
import { type Leveled, median, tiltOf } from "./pdf-tilt";

type Rotation = NonNullable<PdfOcrWord["rotation"]>;
type Axis = readonly [x: number, y: number];

interface Placed extends Leveled {
	word: PdfOcrWord;
}

// The way text reads on a page that has to be turned this far clockwise.
const READING: Record<Rotation, Axis> = { 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] };
// How much of the shorter word's height two words of a row share, at least. A word that two rows may claim, one nearly
// as much as the other, stays on its own: an amount on the wrong row is worse than one on none.
const SHARED_HEIGHT = 0.4;
const RIVAL = 0.6;
const SAME_LEVEL = 0.8;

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
function shareOf(one: Leveled, other: Leveled): number {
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

/** The words on a page put level: its rows straight, around `pivot`, and each box without the height its tilt gives it. */
function level(words: Placed[], slope: number, pivot: number): Placed[] {
	return words.map((word) => {
		const { start, end, middle, height } = word;
		return {
			...word,
			middle: middle - slope * ((start + end) / 2 - pivot),
			height: Math.max(height / 2, height - Math.abs(slope) * (end - start)),
		};
	});
}

/** Whether a word goes on after another. Engines may give the end of a number again, on top of the whole. */
function isAfter(last: Leveled, word: Leveled): boolean {
	if (word.start > last.end - Math.min(last.height, word.height) / 2) return true;
	return word.start > (last.start + last.end) / 2 && shareOf(last, word) > SAME_LEVEL;
}

/** For each word, sorted by where it starts, the one before it on its row, or -1. */
function previousOf(words: Placed[], height: number): number[] {
	const shelves = new Shelves<number>(height);
	const at = (index: number) => words[index] as Placed;
	return words.map((word, index) => {
		// The last word of each row so far.
		const [best, rival] = shelves
			.near(word.middle)
			.filter((last) => isAfter(at(last), word))
			.map((last) => ({ last, share: shareOf(at(last), word) }))
			.sort((one, other) => other.share - one.share);
		const isSure = best && best.share > SHARED_HEIGHT && (rival?.share ?? 0) < best.share * RIVAL;
		if (isSure) shelves.remove(at(best.last).middle, best.last);
		shelves.add(word.middle, index);
		return isSure ? best.last : -1;
	});
}

function rowsOf(words: Placed[], previous: number[]): Placed[][] {
	const rows: Placed[][] = [];
	const rowOf: Placed[][] = [];
	for (const [index, word] of words.entries()) {
		const row = rowOf[previous[index] ?? -1] ?? [];
		if (row.length === 0) rows.push(row);
		row.push(word);
		rowOf[index] = row;
	}
	return rows;
}

function placeTurned(words: PdfOcrWord[], rotation: Rotation, scale: number, firstRow: number): PlacedRun[] {
	const reading = READING[rotation];
	const [x, y] = reading;
	const measured = words.map((word) => measure(word, reading)).sort((one, other) => one.start - other.start);
	const height = median(measured.map((word) => word.height));
	const { slope, rivals } = tiltOf([...measured].sort((one, other) => one.middle - other.middle));
	// Around the middle, so OCR rows stay near native ones.
	const pivot = median(measured.map(({ start, end }) => (start + end) / 2));
	const leveled = level(measured, slope, pivot);
	const previous = previousOf(leveled, height);
	// The page could be at another angle: only what's on one row at both stays together.
	for (const rival of rivals) {
		const others = previousOf(level(measured, rival, pivot), height);
		for (const [index, other] of others.entries()) if (other !== previous[index]) previous[index] = -1;
	}
	return rowsOf(leveled, previous).flatMap((row, index) => {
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
				ocrRow: firstRow + index,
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
	return [...byRotation].flatMap(([rotation, turned], index) =>
		// No page has as many rows as words, so the numbers of one direction don't reach the next one's.
		placeTurned(turned, rotation, scale, index * words.length),
	);
}
