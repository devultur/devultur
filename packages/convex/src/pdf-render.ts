// pdf.js glue for `<Preview>` and `<PdfThumbnail>`, with no React. The module is described structurally, so this
// package's types don't depend on `pdfjs-dist` (an optional peer dependency).
import { decoderFactory } from "./pdf-decoders";

export interface PdfViewport {
	width: number;
	height: number;
}

/**
 * An area of a PDF page to highlight, in fractions (0 to 1) of the page as it is displayed, measured from its top
 * left corner: `{ page: 9, x: 0, y: 0.5, width: 1, height: 0.25 }` is the third quarter of page 9.
 */
export interface PdfHighlight {
	/** Starts at 1. */
	page: number;
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PdfRenderTask {
	promise: Promise<void>;
	cancel(): void;
}

export interface PdfPage {
	getViewport(parameters: { scale: number }): PdfViewport;
	render(parameters: { canvas: HTMLCanvasElement | null; viewport: PdfViewport }): PdfRenderTask;
	getTextContent(): Promise<{ items: ReadonlyArray<object> }>;
	cleanup(): unknown;
}

export interface PdfDocument {
	numPages: number;
	getPage(pageNumber: number): Promise<PdfPage>;
}

export interface PdfLoadingTask {
	promise: Promise<PdfDocument>;
	/** Destroys the document and its worker (pdf.js 6 has no `PDFDocumentProxy.destroy`). */
	destroy(): Promise<void>;
}

/**
 * Where pdf.js's image decoders are: the URL of a copy of the `pdfjs-dist/wasm` folder, or the URL of each file by its
 * name (`jbig2.wasm`, `openjpeg.wasm`).
 */
export type PdfWasmUrl = string | Readonly<Record<string, string>>;

/** The parts of `pdfjs-dist` (legacy build) that the previews use. */
export interface PdfjsModule {
	GlobalWorkerOptions: { workerSrc: string };
	getDocument(source: { data: Uint8Array }): PdfLoadingTask;
	/** Where the image decoders are when the app doesn't say. `loadPdfjs` sets it. */
	wasmUrl?: PdfWasmUrl;
}

/** Imports pdf.js, e.g. `() => import("pdfjs-dist/legacy/build/pdf.mjs")`. */
export type PdfjsLoader = () => Promise<PdfjsModule>;

/** The pdf.js viewer's own cap on iOS and Android: larger canvases run out of memory and render blank. */
export const MOBILE_MAX_CANVAS_PIXELS = 5_242_880;
/** The pdf.js viewer's desktop default. */
export const DESKTOP_MAX_CANVAS_PIXELS = 2 ** 25;

export interface OpenPdfOptions {
	workerSrc?: string;
	wasmUrl?: PdfWasmUrl;
	/** A page has an image whose decoder couldn't be loaded. pdf.js draws the page without it: a scan stays blank. */
	onMissingDecoder?: (error: Error) => void;
}

/** pdf.js throws on a folder without its final `/`. */
function toFolderUrl(wasmUrl: PdfWasmUrl | undefined): PdfWasmUrl | undefined {
	if (typeof wasmUrl !== "string" || wasmUrl.endsWith("/")) return wasmUrl;
	return `${wasmUrl}/`;
}

/**
 * Opens a PDF from bytes already fetched and type-verified: pdf.js never sees the file's URL. All it may ask for is an
 * image decoder. The bytes are copied because pdf.js transfers its buffer to the worker.
 */
export function openPdf(pdfjs: PdfjsModule, bytes: Uint8Array, options: OpenPdfOptions = {}): PdfLoadingTask {
	const { workerSrc, onMissingDecoder } = options;
	const wasmUrl = toFolderUrl(options.wasmUrl || pdfjs.wasmUrl);
	if (workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
	// pdf.js 6 only reads `enableScripting` in the annotation layer, which is never built here (CVE-2026-16633 needs
	// it on). It's passed anyway so a release that reads it at load time keeps PDF JavaScript off.
	// `isEvalSupported` (CVE-2024-4367) was removed in 5.7.284 with the PostScript compiler: the 6.4.299 legacy build
	// and worker never read it and contain no `eval` or `new Function`. Passed anyway: unknown options are ignored.
	const source = {
		data: bytes.slice(),
		enableScripting: false,
		isEvalSupported: false,
		BinaryDataFactory: decoderFactory(wasmUrl, onMissingDecoder),
		// Where WebAssembly is off (a strict CSP), pdf.js imports the JavaScript version of a decoder from the folder.
		// No key without one: an app's loader that adds its own `wasmUrl` before these options would lose it.
		...(typeof wasmUrl === "string" ? { wasmUrl } : {}),
	};
	return pdfjs.getDocument(source);
}

/** A PDF's page count, or `null` when pdf.js can't open it. The document is freed either way. */
export async function countPages(pdfjs: PdfjsModule, file: Blob, workerSrc?: string): Promise<number | null> {
	const task = openPdf(pdfjs, new Uint8Array(await file.arrayBuffer()), { workerSrc });
	try {
		const document = await task.promise;
		return document.numPages;
	} catch {
		return null;
	} finally {
		await task.destroy();
	}
}

function isMobileDevice(): boolean {
	if (typeof navigator === "undefined") return false;
	// iPadOS reports a desktop Mac user agent, but has touch points.
	return /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
}

export function maxCanvasPixels(): number {
	return isMobileDevice() ? MOBILE_MAX_CANVAS_PIXELS : DESKTOP_MAX_CANVAS_PIXELS;
}

/** The device-pixel scale for a canvas of `cssWidth` × `cssHeight`, lowered until it fits `maxPixels`. */
export function outputScale(cssWidth: number, cssHeight: number, maxPixels: number): number {
	const devicePixelRatio = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
	const cssPixels = cssWidth * cssHeight;
	if (cssPixels <= 0) return devicePixelRatio;
	if (cssPixels * devicePixelRatio ** 2 <= maxPixels) return devicePixelRatio;
	return Math.sqrt(maxPixels / cssPixels);
}

/** The page's size in whole CSS pixels at `cssWidth` wide (the page's own width when 0). */
export function cssPageSize(page: PdfPage, cssWidth: number): PdfViewport {
	const naturalViewport = page.getViewport({ scale: 1 });
	const cssScale = cssWidth > 0 ? cssWidth / naturalViewport.width : 1;
	const { width, height } = page.getViewport({ scale: cssScale });
	return { width: Math.floor(width), height: Math.floor(height) };
}

/**
 * Renders a page into `canvas` at `cssWidth` CSS pixels wide (the page's own width when 0), sharp on high-density
 * screens within the canvas pixel cap. Returns the render task so the caller can cancel it.
 */
export function renderPage(page: PdfPage, canvas: HTMLCanvasElement, cssWidth: number): PdfRenderTask {
	const naturalViewport = page.getViewport({ scale: 1 });
	const cssScale = cssWidth > 0 ? cssWidth / naturalViewport.width : 1;
	const cssViewport = page.getViewport({ scale: cssScale });
	const scale = outputScale(cssViewport.width, cssViewport.height, maxCanvasPixels());
	const viewport = page.getViewport({ scale: cssScale * scale });
	canvas.width = Math.floor(viewport.width);
	canvas.height = Math.floor(viewport.height);
	const cssSize = cssPageSize(page, cssWidth);
	canvas.style.width = `${cssSize.width}px`;
	canvas.style.height = `${cssSize.height}px`;
	return page.render({ canvas, viewport });
}

/** The page's text, for screen readers (the canvas itself has none). */
export async function pageText(page: PdfPage): Promise<string> {
	const { items } = await page.getTextContent();
	return items
		.map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
}

/** pdf.js rejects a cancelled render with `RenderingCancelledException`: not an error worth showing. */
export const isRenderCancelled = (error: unknown) =>
	error instanceof Error && error.name === "RenderingCancelledException";
