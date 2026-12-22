// Text of a PDF, with where it sits on each page: its own, and what the app's OCR reads on its images. PDF.js, an
// optional peer, does the reading and loads on demand.
import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Budget } from "./pdf-budget";
import { linesOf, placeRun, type TextRun } from "./pdf-lines";
import { type PdfOcr, type Recognition, recognizePage } from "./pdf-ocr";
import { fileReader, loadDecoders, loadPdfJs, workerFor } from "./pdf-runtime";

export type { PdfOcr, PdfOcrImage, PdfOcrWord } from "./pdf-ocr";
export { type PdfTable, type PdfTableCell, type PdfTableOptions, reconstructPdfTable } from "./pdf-tables";

export interface PdfTextOptions {
	/** Used only to open this document. */
	password?: string;
	/** Only these pages, counted from 1. Those the document doesn't have are left out. */
	pages?: readonly number[];
	/**
	 * Reads a page's image and gives its words. Called for pages without native text and for the images of the others,
	 * unless they're small, like a logo. Always needs `readWasm`, and `@napi-rs/canvas` in Node.js.
	 */
	ocr?: PdfOcr;
	/** Reads a file of `pdfjs-dist/wasm/`: the decoders of scanned images, without which they'd be drawn blank. */
	readWasm?: (filename: string) => Promise<Uint8Array>;
	/** Of the image given to `ocr`. A larger page is drawn less sharply. */
	maxPixelsPerPage?: number;
	signal?: AbortSignal;
	maxBytes?: number;
	maxPages?: number;
	maxItems?: number;
	maxCharacters?: number;
	timeoutMs?: number;
	/**
	 * Reads a file of `pdfjs-dist/cmaps/`, like `UniJIS-UTF16-H.bcmap`. Some fonts, mostly Chinese, Japanese and Korean,
	 * can't be read without theirs, and the extraction then fails with `cmap_missing` rather than lose their text. It must
	 * return the whole file or reject: one cut short can't be told apart.
	 */
	readCMap?: (filename: string) => Promise<Uint8Array>;
}
export interface PdfBox {
	x: number;
	y: number;
	width: number;
	height: number;
}
/** A piece of text drawn in one go: a word, a cell, or part of either. Its box goes from the baseline to the font's top. */
export interface PdfTextItem extends PdfBox {
	text: string;
	/** `ltr`, `rtl`, or `ttb` for vertical writing. */
	direction: string;
	/** Set on what OCR read. */
	source?: "ocr";
	/** From 0 to 1, when the OCR engine gave it. */
	confidence?: number;
}
/** Everything on one visual row of the page, whatever its columns: a movement's date, description and amount. */
export interface PdfTextLine extends PdfBox {
	/** Its items' texts, spaced where they're apart: a best reading of the row. The items and their boxes are exact. */
	text: string;
	items: PdfTextItem[];
}
export interface PdfTextPage {
	number: number;
	width: number;
	height: number;
	rotation: number;
	/**
	 * No letters or digits found after extraction, or an image of it can't be decoded and may have some. A blank page can
	 * also have this flag.
	 */
	requiresOcr: boolean;
	/** Whether `ocr` was given an image of this page. Its words, if any, are among the items. */
	ocrApplied?: boolean;
	lines: PdfTextLine[];
}
export interface PdfExtraction {
	/** Of the document, whichever pages were read. */
	pageCount: number;
	pages: PdfTextPage[];
}
/**
 * Why an extraction failed. `unavailable`: PDF.js isn't installed or couldn't start, whatever the document.
 * `cmap_missing` and `decoder_missing`: see `readCMap` and `readWasm`.
 */
export type PdfExtractionFailure =
	| "password_required"
	| "incorrect_password"
	| "invalid_pdf"
	| "cmap_missing"
	| "limit_exceeded"
	| "aborted"
	| "timeout"
	| "decoder_missing"
	| "ocr_failed"
	| "unavailable";

/** Never carries the document's text, its password or PDF.js's own message. */
export class PdfExtractionError extends Error {
	readonly code: PdfExtractionFailure;
	constructor(code: PdfExtractionFailure) {
		super(`PDF extraction failed (${code})`);
		this.name = "PdfExtractionError";
		this.code = code;
	}
}
function limit(value: number) {
	if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError("PDF limits must be positive safe integers");
	return value;
}

// How long an extraction keeps the thread before the rest of the app gets a turn, in milliseconds.
const TURN_MS = 20;

async function extractPage(
	page: PDFPageProxy,
	budget: Budget,
	recognition: Recognition | undefined,
): Promise<PdfTextPage> {
	const viewport = page.getViewport({ scale: 1 });
	const runs: ReturnType<typeof placeRun>[] = [];
	const verticalFonts = new Set<string>();
	const reader = page.streamTextContent().getReader();
	try {
		while (true) {
			await budget.pause();
			const chunk = await reader.read();
			if (chunk.done) break;
			for (const [name, style] of Object.entries(chunk.value.styles as Record<string, { vertical?: boolean }>)) {
				if (style.vertical) verticalFonts.add(name);
			}
			for (const item of chunk.value.items) {
				if (!("str" in item)) continue;
				budget.characters -= item.str.length;
				if (--budget.items < 0 || budget.characters < 0) throw new PdfExtractionError("limit_exceeded");
				// Spaces too: they part two pieces however close.
				if (item.str) runs.push(placeRun(item as TextRun, verticalFonts.has(item.fontName), viewport));
			}
		}
	} finally {
		// Not only released: a page half read keeps its worker waiting for a reader, and the document from closing. PDF.js
		// tells the worker only with a reason.
		void reader.cancel(new Error("Extraction stopped")).catch(() => {});
	}
	const recognized = recognition && (await recognizePage(page, runs, recognition, budget));
	const lines = linesOf(recognized?.runs ?? runs);
	return {
		number: page.pageNumber,
		width: viewport.width,
		height: viewport.height,
		rotation: viewport.rotation,
		requiresOcr: !!recognized?.hasFailedImages || !lines.some((line) => /[\p{L}\p{N}]/u.test(line.text)),
		...(recognized?.isApplied ? { ocrApplied: true } : {}),
		lines,
	};
}

const DOCUMENT_ERRORS = new Set(["InvalidPDFException", "UnknownErrorException", "FormatError"]);

function failureOf(error: unknown, hasPassword: boolean): PdfExtractionError {
	if (error instanceof PdfExtractionError) return error;
	const name = error instanceof Error ? error.name : "";
	if (name === "PasswordException") {
		return new PdfExtractionError(hasPassword ? "incorrect_password" : "password_required");
	}
	return new PdfExtractionError(DOCUMENT_ERRORS.has(name) ? "invalid_pdf" : "unavailable");
}

/**
 * Extracts a PDF's text: per page, its visual rows from top to bottom, each with its items. Boxes are in points
 * from the top left of the page as it's displayed, rotation applied.
 */
export async function extractPdfText(bytes: Uint8Array, options: PdfTextOptions = {}): Promise<PdfExtraction> {
	// Both are the caller's, who may change them while it reads.
	const { password, signal, readCMap, readWasm, ocr } = options;
	const wanted = options.pages && new Set(options.pages.map(limit));
	const maxPixels = limit(options.maxPixelsPerPage ?? 12_000_000);
	const maxBytes = limit(options.maxBytes ?? 32 * 1024 * 1024);
	const maxPages = limit(options.maxPages ?? 100);
	const timeout = limit(options.timeoutMs ?? 30_000);
	if (timeout > 2_147_483_647) throw new RangeError("PDF timeout is too large");
	if (bytes.byteLength > maxBytes) throw new PdfExtractionError("limit_exceeded");
	const data = new Uint8Array(bytes);
	const deadline = Date.now() + timeout;
	let stoppedBy: PdfExtractionFailure | undefined;
	// For the app's OCR, which may outlive the extraction otherwise.
	const controller = new AbortController();
	const check = () => {
		if (signal?.aborted) throw new PdfExtractionError("aborted");
		// The timer can't fire while PDF.js keeps this thread busy.
		if (stoppedBy || Date.now() >= deadline) throw new PdfExtractionError(stoppedBy ?? "timeout");
	};
	// Without a worker PDF.js reads in this thread, a promise after another: no timer, request or abort gets in between.
	let turnStart = Date.now();
	const giveTurn = async () => {
		await new Promise((resolve) => setTimeout(resolve));
		turnStart = Date.now();
		check();
	};
	const pause = async () => (Date.now() - turnStart >= TURN_MS ? giveTurn() : check());
	const budget = {
		items: limit(options.maxItems ?? 100_000),
		characters: limit(options.maxCharacters ?? 2_000_000),
		check,
		pause,
	};
	check();
	let close: (() => Promise<void>) | undefined;
	let stop: (code: PdfExtractionFailure) => void = () => {};
	const stopped = new Promise<never>((_, reject) => {
		stop = (code) => {
			stoppedBy = code;
			controller.abort();
			reject(new PdfExtractionError(code));
		};
	});
	const { missing, PdfFiles } = fileReader(readCMap, stopped);
	const abort = () => stop("aborted");
	const timer = setTimeout(() => stop("timeout"), timeout);
	signal?.addEventListener("abort", abort, { once: true });
	async function read(): Promise<PdfExtraction> {
		// Before PDF.js decodes any image, which it does as soon as it's asked where they are.
		if (ocr) await loadDecoders(readWasm);
		const pdfjs = await loadPdfJs();
		check();
		const { worker, leave } = workerFor(pdfjs);
		close = () => leave(undefined);
		const opening = pdfjs.getDocument({
			data,
			worker,
			password,
			BinaryDataFactory: PdfFiles,
			useWorkerFetch: false,
			disableFontFace: true,
			useSystemFonts: false,
			enableXfa: false,
			verbosity: 0,
			stopAtErrors: true,
		});
		close = () => leave(opening);
		const document = await opening.promise;
		const pageCount = document.numPages;
		const numbers = Array.from({ length: pageCount }, (_, index) => index + 1).filter((number) =>
			wanted ? wanted.has(number) : true,
		);
		if (numbers.length > maxPages) throw new PdfExtractionError("limit_exceeded");
		const recognition = ocr && {
			ocr,
			maxPixels,
			factory: document.canvasFactory,
			ops: pdfjs.OPS,
			signal: controller.signal,
		};
		const pages: PdfTextPage[] = [];
		for (const number of numbers) {
			// On every page, whatever the clock says: in a Cloudflare Worker it stands still between turns.
			await giveTurn();
			const page = await document.getPage(number);
			try {
				pages.push(await extractPage(page, budget, recognition));
			} finally {
				page.cleanup();
			}
			if (missing.isAny) throw new PdfExtractionError("cmap_missing");
		}
		check();
		return { pageCount, pages };
	}
	try {
		return await Promise.race([read(), stopped]);
	} catch (error) {
		throw failureOf(error, password !== undefined);
	} finally {
		controller.abort();
		clearTimeout(timer);
		signal?.removeEventListener("abort", abort);
		// Not awaited: it can take as long as the page PDF.js is on. The caller's time is up.
		void close?.().catch(() => {});
	}
}
