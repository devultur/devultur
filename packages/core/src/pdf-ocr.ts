// Reads with the app's own OCR what a page shows as an image. PDF.js draws the page; what it already has as text is
// covered first, so nothing is read twice.
import type { OPS, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { type PdfBox, PdfExtractionError } from "./documents";
import type { Budget } from "./pdf-budget";
import { imagesOf } from "./pdf-images";
import type { PlacedRun } from "./pdf-lines";
import { placeWords } from "./pdf-ocr-words";
import { median } from "./pdf-tilt";

/** What there is to read on a page: the images it draws, or all of it when it has no text of its own. */
export interface PdfOcrImage {
	page: number;
	/** One byte per pixel, row by row from the top. White is 255. */
	grayscale: Uint8Array;
	width: number;
	height: number;
	/** Aborts when the extraction stops for any reason. */
	signal: AbortSignal;
}

/** A word, with its box in pixels of the image it was read from. */
export interface PdfOcrWord extends PdfBox {
	text: string;
	/** From 0 to 1. */
	confidence?: number;
	/** How far clockwise the image has to be turned for the word to be upright. */
	rotation?: 0 | 90 | 180 | 270;
}

export type PdfOcr = (image: PdfOcrImage) => Promise<readonly PdfOcrWord[]>;

export interface Recognition {
	ocr: PdfOcr;
	maxPixels: number;
	factory: object;
	ops: typeof OPS;
	signal: AbortSignal;
}

interface Target {
	canvas: HTMLCanvasElement;
	context: CanvasRenderingContext2D;
}
interface CanvasFactory {
	create(width: number, height: number): Target;
	destroy(target: Target): void;
}

const POINTS_PER_INCH = 72;
// Under this, engines misread digits of ordinary print.
const DPI = 240;
const MAX_SIDE = 32_767;
// Of the page. Smaller images are logos, signatures and icons.
const MIN_IMAGES_SHARE = 0.03;
const WHITE = 255;
// Darker than this is ink. Fewer pixels of it than a short word has are specks.
const INK = 220;
const MIN_INK_PIXELS = 150;
// Around native text, as a share of its height: letters go below their baseline, and boxes aren't exact.
const MASK_MARGIN = 0.22;
// Sines. Text up to five degrees off is of a scan put askew.
const STRAIGHT = 1e-3;
const MOST_ASKEW = 0.087;
// In points: larger text, if it's also several times the page's own, is a stamp across it.
const STAMP_SIZE = 30;
const STAMP_RATIO = 3;
const USUAL_SIZE = 10;
const ENOUGH_RUNS = 5;

const hasLetters = ({ item }: PlacedRun) => /[\p{L}\p{N}]/u.test(item.text);
const areaOf = ({ width, height }: PdfBox) => width * height;

/** Calls `paint` with the part of each pixel row that falls in the box. */
function eachRow(box: PdfBox, scale: number, width: number, height: number, paint: (from: number, to: number) => void) {
	const left = Math.max(0, Math.floor(box.x * scale));
	const right = Math.min(width, Math.ceil((box.x + box.width) * scale));
	const bottom = Math.min(height, Math.ceil((box.y + box.height) * scale));
	if (right <= left) return;
	for (let row = Math.max(0, Math.floor(box.y * scale)); row < bottom; row++)
		paint(row * width + left, row * width + right);
}

/** The part of a line where `from + step * x` is between two values. */
function where(from: number, step: number, low: number, high: number): [number, number] {
	if (Math.abs(step) < 1e-9) return from >= low && from <= high ? [-Infinity, Infinity] : [0, 0];
	const ends = [(low - from) / step, (high - from) / step] as const;
	return [Math.min(...ends), Math.max(...ends)];
}

/** Boxes, a pixel row high, over text that reads a bit askew, as in a scan with its text recognized. */
function askewBoxes({ origin, reading, length, size }: PlacedRun, margin: number, scale: number): PdfBox[] {
	const [x, y] = reading;
	const corners = [
		[-margin, -size - margin],
		[length + margin, -size - margin],
		[-margin, margin],
		[length + margin, margin],
	].map(([along = 0, down = 0]) => origin[1] + along * y + down * x);
	const top = Math.max(0, Math.floor(Math.min(...corners) * scale));
	const rows = Math.min(MAX_SIDE, Math.ceil(Math.max(...corners) * scale)) - top;
	return Array.from({ length: Math.max(0, rows) }, (_, index) => {
		const rowTop = (top + index) / scale;
		const down = rowTop - origin[1];
		const alongText = where(down * y - origin[0] * x, x, -margin, length + margin);
		const acrossText = where(down * x + origin[0] * y, -y, -size - margin, margin);
		const start = Math.max(alongText[0], acrossText[0]);
		return { x: start, y: rowTop, width: Math.min(alongText[1], acrossText[1]) - start, height: 0.5 / scale };
	});
}

/**
 * What native text covers. Text at an angle or far larger than the rest is a watermark or a stamp, and covering it would
 * take the scan under it: what OCR makes of it is the lesser harm.
 */
function coverOf(run: PlacedRun, stampSize: number, scale: number): PdfBox[] {
	const { item, reading } = run;
	if (!item.text.trim() || run.size > stampSize) return [];
	const askew = Math.min(Math.abs(reading[0]), Math.abs(reading[1]));
	if (askew > MOST_ASKEW) return [];
	const margin = item.height * MASK_MARGIN;
	if (askew > STRAIGHT) return askewBoxes(run, run.size * MASK_MARGIN, scale);
	return [{ x: item.x - margin, y: item.y - margin, width: item.width + 2 * margin, height: item.height + 2 * margin }];
}

/** The size from which text is a stamp. On a page with little text, its own may be the stamp. */
function stampSizeOf(runs: PlacedRun[]): number {
	const sizes = runs.filter(hasLetters).map(({ size }) => size);
	return Math.max(STAMP_SIZE, STAMP_RATIO * (sizes.length < ENOUGH_RUNS ? USUAL_SIZE : median(sizes)));
}

/** The drawing in gray: only its regions, without the native text in them. Nothing when there's no ink left. */
function readable(target: Target, regions: PdfBox[], runs: PlacedRun[], scale: number): Uint8Array | undefined {
	const { width, height } = target.canvas;
	const { data } = target.context.getImageData(0, 0, width, height);
	const pixels = new Uint8Array(width * height).fill(WHITE);
	for (const region of regions) {
		eachRow(region, scale, width, height, (from, to) => {
			for (let pixel = from; pixel < to; pixel++) {
				const [red = 0, green = 0, blue = 0] = [data[pixel * 4], data[pixel * 4 + 1], data[pixel * 4 + 2]];
				pixels[pixel] = (red * 77 + green * 150 + blue * 29) >> 8;
			}
		});
	}
	const stampSize = stampSizeOf(runs);
	for (const box of runs.flatMap((run) => coverOf(run, stampSize, scale))) {
		eachRow(box, scale, width, height, (from, to) => pixels.fill(WHITE, from, to));
	}
	let inkPixels = 0;
	for (const pixel of pixels) if (pixel < INK) inkPixels++;
	return inkPixels >= MIN_INK_PIXELS ? pixels : undefined;
}

/** Pixels per point: a page too large for the limit is read less sharply rather than refused. */
function scaleFor(width: number, height: number, maxPixels: number): number {
	// Sides are rounded up to whole pixels.
	const affordable = Math.sqrt(maxPixels / (width * height)) * 0.999;
	return Math.min(DPI / POINTS_PER_INCH, affordable, (MAX_SIDE - 1) / Math.max(width, height));
}

async function draw(page: PDFPageProxy, regions: PdfBox[], runs: PlacedRun[], options: Recognition) {
	const { width, height } = page.getViewport({ scale: 1 });
	const scale = scaleFor(width, height, options.maxPixels);
	const viewport = page.getViewport({ scale });
	const factory = options.factory as CanvasFactory;
	const target = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
	try {
		const task = page.render({
			canvas: target.canvas,
			viewport,
			annotationMode: 0,
			// A browser gives a page drawn for the screen no turn while its tab is hidden.
			intent: "print",
		});
		const cancel = () => task.cancel();
		options.signal.addEventListener("abort", cancel, { once: true });
		try {
			await task.promise;
		} finally {
			options.signal.removeEventListener("abort", cancel);
		}
		const grayscale = readable(target, regions, runs, scale);
		const { width: imageWidth, height: imageHeight } = target.canvas;
		return grayscale && { grayscale, width: imageWidth, height: imageHeight, scale };
	} finally {
		factory.destroy(target);
	}
}

const isBlank = (word: PdfOcrWord) => typeof word?.text === "string" && !word.text.trim();
const ROTATIONS = new Set<unknown>([undefined, 0, 90, 180, 270]);

/** The word cut to the image, or a failure: an engine whose boxes can't be trusted would put amounts on other rows. */
function validWord(word: PdfOcrWord, image: { width: number; height: number }): PdfOcrWord {
	if (!word) throw new PdfExtractionError("ocr_failed");
	const { text, confidence, rotation } = word;
	const x = Math.max(0, word.x);
	const y = Math.max(0, word.y);
	const width = Math.min(image.width, word.x + word.width) - x;
	const height = Math.min(image.height, word.y + word.height) - y;
	const isPlaced = width > 0 && height > 0 && Number.isFinite(width + height);
	const isSure = confidence === undefined || (confidence >= 0 && confidence <= 1);
	if (typeof text !== "string" || !isPlaced || !isSure || !ROTATIONS.has(rotation)) {
		throw new PdfExtractionError("ocr_failed");
	}
	return { text, confidence, rotation, x, y, width, height };
}

interface Recognized {
	/** The page's native runs and what OCR read. */
	runs: PlacedRun[];
	/** Whether the engine was given an image. */
	isApplied: boolean;
	hasFailedImages: boolean;
}

export async function recognizePage(
	page: PDFPageProxy,
	runs: PlacedRun[],
	options: Recognition,
	budget: Budget,
): Promise<Recognized> {
	const { width, height } = page.getViewport({ scale: 1 });
	const wholePage = [{ x: 0, y: 0, width, height }];
	const images = await imagesOf(page, options.ops);
	budget.check();
	// A font may give no letters for text that can be seen: then it's drawn, not covered, and read like the rest.
	const isNative = runs.some(hasLetters);
	const covered = images.boxes.reduce((total, box) => total + areaOf(box), 0);
	const isWorthReading = covered >= width * height * MIN_IMAGES_SHARE;
	const unread = { runs, isApplied: false, hasFailedImages: false };
	if (isNative && !images.hasPattern && !isWorthReading) return unread;
	const regions = isNative && !images.hasPattern ? images.boxes : wholePage;
	const image = await draw(page, regions, isNative ? runs : [], options);
	budget.check();
	const hasFailedImages = images.haveFailed();
	if (!image) return { ...unread, hasFailedImages };
	const { scale, ...drawing } = image;
	const read = async () => options.ocr({ page: page.pageNumber, ...drawing, signal: options.signal });
	const answer = await read().catch(() => {
		throw new PdfExtractionError("ocr_failed");
	});
	budget.check();
	if (!Array.isArray(answer)) throw new PdfExtractionError("ocr_failed");
	const words = answer.filter((word) => !isBlank(word)).map((word) => validWord(word, image));
	budget.items -= words.length;
	budget.characters -= words.reduce((total, { text }) => total + text.length, 0);
	if (budget.items < 0 || budget.characters < 0) throw new PdfExtractionError("limit_exceeded");
	const placed = placeWords(words, scale);
	return { runs: isNative || words.length === 0 ? [...runs, ...placed] : placed, isApplied: true, hasFailedImages };
}
