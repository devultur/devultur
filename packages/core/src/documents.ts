import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface PdfTextOptions {
	/** Used only to open this document. */
	password?: string;
	signal?: AbortSignal;
	maxBytes?: number;
	maxPages?: number;
	maxItems?: number;
	maxCharacters?: number;
	timeoutMs?: number;
	/** Trusted location of the PDF.js decoder assets, including the trailing slash. */
	wasmUrl?: string;
}
export interface PdfBox {
	x: number;
	y: number;
	width: number;
	height: number;
}
export interface PdfTextItem extends PdfBox {
	text: string;
	direction: string;
}
export interface PdfTextLine extends PdfBox {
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
type Failure = "password_required" | "incorrect_password" | "invalid_pdf" | "limit_exceeded" | "aborted" | "timeout";
export class PdfExtractionError extends Error {
	readonly code: Failure;
	constructor(code: Failure) {
		super(`PDF extraction failed (${code})`);
		this.name = "PdfExtractionError";
		this.code = code;
	}
}
function limit(value: number) {
	if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError("PDF limits must be positive safe integers");
	return value;
}

interface Budget {
	items: number;
	characters: number;
	check: () => void;
}
function box(x: number, y: number, xx: number, yy: number): PdfBox {
	return { x: Math.min(x, xx), y: Math.min(y, yy), width: Math.abs(xx - x), height: Math.abs(yy - y) };
}
function itemBox(transform: number[], width: number, height: number, scale: number) {
	const [a, b, , , x, y] = transform;
	const length = Math.hypot(a, b) || 1;
	const ux = a / length,
		uy = b / length;
	const dx = width * scale * ux,
		dy = width * scale * uy;
	const hx = height * scale * uy,
		hy = -height * scale * ux;
	return box(
		Math.min(x, x + dx, x + hx, x + dx + hx),
		Math.min(y, y + dy, y + hy, y + dy + hy),
		Math.max(x, x + dx, x + hx, x + dx + hx),
		Math.max(y, y + dy, y + hy, y + dy + hy),
	);
}

function lineOf(items: PdfTextItem[]): PdfTextLine {
	let left = Infinity,
		top = Infinity,
		right = -Infinity,
		bottom = -Infinity;
	for (const item of items) {
		left = Math.min(left, item.x);
		top = Math.min(top, item.y);
		right = Math.max(right, item.x + item.width);
		bottom = Math.max(bottom, item.y + item.height);
	}
	return {
		...box(left, top, right, bottom),
		text: items
			.map((i) => i.text)
			.join("")
			.trim(),
		items,
	};
}

async function extractPage(page: PDFPageProxy, budget: Budget) {
	const viewport = page.getViewport({ scale: 1 });
	const lines: PdfTextLine[] = [];
	let items: PdfTextItem[] = [];
	const finish = () => {
		if (items.length === 0) return;
		const line = lineOf(items);
		if (line.text) lines.push(line);
		items = [];
	};
	const reader = page.streamTextContent().getReader();
	try {
		while (true) {
			budget.check();
			const chunk = await reader.read();
			if (chunk.done) break;
			for (const item of chunk.value.items) {
				if (!("str" in item)) continue;
				budget.characters -= item.str.length;
				if (--budget.items < 0 || budget.characters < 0) throw new PdfExtractionError("limit_exceeded");
				if (item.str) {
					const [a, b, , , tx, ty] = item.transform;
					const [x, y] = viewport.convertToViewportPoint(tx, ty);
					const [xx, yy] = viewport.convertToViewportPoint(tx + a, ty + b);
					const rect = itemBox([xx - x, yy - y, 0, 0, x, y], item.width, item.height, page.userUnit);
					items.push({ ...rect, text: item.str, direction: item.dir });
				}
				if (item.hasEOL) finish();
			}
		}
		finish();
	} finally {
		reader.releaseLock();
		page.cleanup();
	}
	return {
		number: page.pageNumber,
		width: viewport.width,
		height: viewport.height,
		rotation: viewport.rotation,
		requiresOcr: !lines.some((line) => /[\p{L}\p{N}]/u.test(line.text)),
		lines,
	};
}

/** Extract native PDF text in reading order. Boxes use the rotated page's top-left origin, in points. */
export async function extractPdfText(bytes: Uint8Array, options: PdfTextOptions = {}): Promise<PdfExtraction> {
	const maxBytes = limit(options.maxBytes ?? 32 * 1024 * 1024);
	const maxPages = limit(options.maxPages ?? 100);
	const timeout = limit(options.timeoutMs ?? 30000);
	if (timeout > 2147483647) throw new RangeError("PDF timeout is too large");
	if (bytes.byteLength > maxBytes) throw new PdfExtractionError("limit_exceeded");
	const deadline = Date.now() + timeout;
	const check = () => {
		if (options.signal?.aborted) throw new PdfExtractionError("aborted");
		if (Date.now() >= deadline) throw new PdfExtractionError("timeout");
	};
	const budget = {
		items: limit(options.maxItems ?? 100000),
		characters: limit(options.maxCharacters ?? 2000000),
		check,
	};
	check();
	let task: ReturnType<typeof import("pdfjs-dist/legacy/build/pdf.mjs").getDocument> | undefined;
	let stop: (code: Failure) => void = () => {};
	const stopped = new Promise<never>((_, reject) => {
		stop = (code) => reject(new PdfExtractionError(code));
	});
	const abort = () => stop("aborted");
	const timer = setTimeout(() => stop("timeout"), timeout);
	options.signal?.addEventListener("abort", abort, { once: true });
	async function read() {
		const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
		check();
		task = getDocument({
			data: new Uint8Array(bytes),
			password: options.password,
			wasmUrl: options.wasmUrl,
			disableFontFace: true,
			useSystemFonts: false,
			enableXfa: false,
			verbosity: 0,
			stopAtErrors: true,
		});
		const document = await task.promise;
		if (document.numPages > maxPages) throw new PdfExtractionError("limit_exceeded");
		const pages: PdfTextPage[] = [];
		for (let number = 1; number <= document.numPages; number++) {
			check();
			pages.push(await extractPage(await document.getPage(number), budget));
		}
		check();
		return { pageCount: pages.length, pages };
	}
	try {
		return await Promise.race([read(), stopped]);
	} catch (error) {
		if (error instanceof PdfExtractionError) throw error;
		if (error instanceof Error && error.name === "PasswordException")
			throw new PdfExtractionError(options.password ? "incorrect_password" : "password_required");
		throw new PdfExtractionError("invalid_pdf");
	} finally {
		clearTimeout(timer);
		options.signal?.removeEventListener("abort", abort);
		await task?.destroy().catch(() => {});
	}
}
