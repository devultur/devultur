// OCR words as runs of the page. An engine gives a box around each word's ink, so one with a "p" reaches lower than its
// neighbor and one without tall letters is shorter. Runs share a row by baseline and size, which here are the row's own.
import type { PdfBox } from "./documents";
import type { PlacedRun } from "./pdf-lines";
import type { PdfOcrWord } from "./pdf-ocr";

type Rotation = NonNullable<PdfOcrWord["rotation"]>;

interface Placed {
	word: PdfOcrWord;
	/** Along the way it reads, and across it, down from the top. */
	start: number;
	end: number;
	top: number;
	bottom: number;
}

// The way text reads on a page that has to be turned this far clockwise.
const READING: Record<Rotation, readonly [number, number]> = { 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] };
// Of the shorter one's height. Compared with the nearest word before it, so a page scanned askew still has rows.
const SHARED_HEIGHT = 0.3;

const median = (values: number[]) => [...values].sort((one, other) => one - other)[values.length >> 1] ?? 0;

function measure(word: PdfOcrWord, [x, y]: readonly [number, number]): Placed {
	const along = [word.x * x + word.y * y, (word.x + word.width) * x + (word.y + word.height) * y];
	const across = [word.y * x - word.x * y, (word.y + word.height) * x - (word.x + word.width) * y];
	return {
		word,
		start: Math.min(...along),
		end: Math.max(...along),
		top: Math.min(...across),
		bottom: Math.max(...across),
	};
}

function shareOf(one: Placed, other: Placed): number {
	const shared = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
	return shared / Math.min(one.bottom - one.top, other.bottom - other.top);
}

function rowsOf(words: Placed[]): Placed[][] {
	const rows: Placed[][] = [];
	for (const word of [...words].sort((one, other) => one.start - other.start)) {
		let nearest: Placed[] | undefined;
		let best = SHARED_HEIGHT;
		for (const row of rows) {
			const share = shareOf(row.at(-1) as Placed, word);
			if (share <= best) continue;
			nearest = row;
			best = share;
		}
		if (nearest) nearest.push(word);
		else rows.push([word]);
	}
	return rows;
}

/** `scale` is the image's pixels per point. */
export function placeWords(words: readonly PdfOcrWord[], scale: number): PlacedRun[] {
	const byRotation = new Map<Rotation, PdfOcrWord[]>();
	for (const word of words) {
		const rotation = word.rotation ?? 0;
		byRotation.set(rotation, [...(byRotation.get(rotation) ?? []), word]);
	}
	return [...byRotation].flatMap(([rotation, turned]) => {
		const reading = READING[rotation];
		const [x, y] = reading;
		return rowsOf(turned.map((word) => measure(word, reading))).flatMap((row) => {
			const baseline = median(row.map(({ bottom }) => bottom));
			const size = median(row.map(({ top, bottom }) => bottom - top)) / scale;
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
	});
}
