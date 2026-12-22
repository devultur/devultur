// Native text of a PDF, with where it sits on each page. PDF.js, an optional peer, does the reading and loads on demand.
import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { linesOf, placeRun, type TextRun } from "./pdf-lines";

export interface PdfTextOptions {
	/** Used only to open this document. */
	password?: string;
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
	/** No native letters or digits found. A blank page can also have this flag. */
	requiresOcr: boolean;
	lines: PdfTextLine[];
}
export interface PdfExtraction {
	pageCount: number;
	pages: PdfTextPage[];
}
/**
 * Why an extraction failed. `unavailable`: PDF.js isn't installed or couldn't start, whatever the document.
 * `cmap_missing`: see `readCMap`.
 */
export type PdfExtractionFailure =
	| "password_required"
	| "incorrect_password"
	| "invalid_pdf"
	| "cmap_missing"
	| "limit_exceeded"
	| "aborted"
	| "timeout"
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

interface Budget {
	items: number;
	characters: number;
	/** Throws once the extraction has to stop. */
	check: () => void;
	/** Checks, letting the app's own work in from time to time. */
	pause: () => Promise<void>;
}

async function extractPage(page: PDFPageProxy, budget: Budget): Promise<PdfTextPage> {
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
		page.cleanup();
	}
	const lines = linesOf(runs);
	return {
		number: page.pageNumber,
		width: viewport.width,
		height: viewport.height,
		rotation: viewport.rotation,
		requiresOcr: !lines.some((line) => /[\p{L}\p{N}]/u.test(line.text)),
		lines,
	};
}

/** PDF.js, reading in this thread unless the app gave it a worker: a bundle can't find the worker's file by itself. */
async function loadPdfJs() {
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const { workerPort, workerSrc } = pdfjs.GlobalWorkerOptions;
	// The second is what PDF.js sets itself in Node.
	if (!workerPort && (!workerSrc || workerSrc === "./pdf.worker.mjs")) {
		// @ts-expect-error It ships no types. Loading it is enough: PDF.js looks for it before its file.
		await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
	}
	return pdfjs;
}

type PdfJs = Awaited<ReturnType<typeof loadPdfJs>>;

/**
 * The worker to read with, and how to leave it. PDF.js would close the app's own `workerPort` with every document, and
 * refuse the next one meanwhile.
 */
function workerFor({ GlobalWorkerOptions, PDFWorker }: PdfJs) {
	const port = GlobalWorkerOptions.workerPort;
	const worker = port ? PDFWorker.create({ port, verbosity: 0 }) : new PDFWorker({ verbosity: 0 });
	let isReady = false;
	worker.promise.then(
		() => {
			isReady = true;
		},
		() => {},
	);
	const leave = async (task: { destroy: () => Promise<void> } | undefined) => {
		const closing = task?.destroy().catch(() => {});
		// The document can't close before its worker starts, which it may never do.
		if (isReady) await closing;
		if (!port) worker.destroy();
	};
	return { worker, leave };
}

// How every CMap file starts, after a byte of its own. A server may answer a missing one with a page that says so.
const CMAP_START = [0xe0, 0x52, ...new TextEncoder().encode("Copyright")];
const isCMap = (file: Uint8Array) => CMAP_START.every((byte, index) => file[index + 1] === byte);

/** Hands PDF.js the CMaps it asks for, and notes one it can't have: PDF.js only drops that font's text. */
function cMapReader(readCMap: PdfTextOptions["readCMap"], stopped: Promise<never>) {
	const missing = { isAny: false };
	class CMapFiles {
		async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
			// The rest (standard fonts, image decoders) only matters to draw a page.
			if (kind !== "cMapUrl") throw new Error("Not needed to read text");
			try {
				// PDF.js closes nothing while it waits for one.
				const file = readCMap && new Uint8Array(await Promise.race([readCMap(filename), stopped]));
				if (file && isCMap(file)) return file;
			} catch {}
			missing.isAny = true;
			throw new Error("CMap not available");
		}
	}
	return { missing, CMapFiles };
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
 * Extracts a PDF's native text: per page, its visual rows from top to bottom, each with its items. Boxes are in points
 * from the top left of the page as it's displayed, rotation applied.
 */
export async function extractPdfText(bytes: Uint8Array, options: PdfTextOptions = {}): Promise<PdfExtraction> {
	// Both are the caller's, who may change them while it reads.
	const { password, signal, readCMap } = options;
	const maxBytes = limit(options.maxBytes ?? 32 * 1024 * 1024);
	const maxPages = limit(options.maxPages ?? 100);
	const timeout = limit(options.timeoutMs ?? 30_000);
	if (timeout > 2_147_483_647) throw new RangeError("PDF timeout is too large");
	if (bytes.byteLength > maxBytes) throw new PdfExtractionError("limit_exceeded");
	const data = new Uint8Array(bytes);
	const deadline = Date.now() + timeout;
	let stoppedBy: PdfExtractionFailure | undefined;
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
			reject(new PdfExtractionError(code));
		};
	});
	const { missing, CMapFiles } = cMapReader(readCMap, stopped);
	const abort = () => stop("aborted");
	const timer = setTimeout(() => stop("timeout"), timeout);
	signal?.addEventListener("abort", abort, { once: true });
	async function read(): Promise<PdfExtraction> {
		const pdfjs = await loadPdfJs();
		check();
		const { worker, leave } = workerFor(pdfjs);
		close = () => leave(undefined);
		const opening = pdfjs.getDocument({
			data,
			worker,
			password,
			BinaryDataFactory: CMapFiles,
			useWorkerFetch: false,
			disableFontFace: true,
			useSystemFonts: false,
			enableXfa: false,
			verbosity: 0,
			stopAtErrors: true,
		});
		close = () => leave(opening);
		const document = await opening.promise;
		if (document.numPages > maxPages) throw new PdfExtractionError("limit_exceeded");
		const pages: PdfTextPage[] = [];
		for (let number = 1; number <= document.numPages; number++) {
			// On every page, whatever the clock says: in a Cloudflare Worker it stands still between turns.
			await giveTurn();
			pages.push(await extractPage(await document.getPage(number), budget));
			if (missing.isAny) throw new PdfExtractionError("cmap_missing");
		}
		check();
		return { pageCount: pages.length, pages };
	}
	try {
		return await Promise.race([read(), stopped]);
	} catch (error) {
		throw failureOf(error, password !== undefined);
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", abort);
		// Not awaited: it can take as long as the page PDF.js is on. The caller's time is up.
		void close?.().catch(() => {});
	}
}
