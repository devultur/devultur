// `@devultur/convex/pdfjs`: the default pdf.js loader for `PdfPreviewProvider`, and `countPdfPages` for uploads. A
// separate entry so that apps without `pdfjs-dist` installed never bundle an import their bundler can't resolve.
import { countPages, type PdfjsLoader, type PdfjsModule } from "./pdf-render";

/** The worker next to the legacy build, resolved by your bundler from this package. */
export const defaultPdfWorkerSrc = () => new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).href;

/** The decoders of scanned images, resolved by your bundler from this package. Each loads with the first scan. */
export const defaultPdfWasmUrl = () => ({
	"jbig2.wasm": new URL("pdfjs-dist/wasm/jbig2.wasm", import.meta.url).href,
	"openjpeg.wasm": new URL("pdfjs-dist/wasm/openjpeg.wasm", import.meta.url).href,
});

/** `undefined` in a bundle without `import.meta.url` (an IIFE): previews still work, and scans ask for a `wasmUrl`. */
function bundledWasmUrl() {
	try {
		return defaultPdfWasmUrl();
	} catch {
		return undefined;
	}
}

/**
 * Imports the pdf.js legacy build (Safari and iOS 18+; the modern build needs iOS 26.2) and, unless a worker is set
 * already, points `GlobalWorkerOptions.workerSrc` at `defaultPdfWorkerSrc()`. Its image decoders come from
 * `defaultPdfWasmUrl()` unless `PdfPreviewProvider` has a `wasmUrl`.
 */
export async function loadPdfjs(): Promise<PdfjsModule> {
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = defaultPdfWorkerSrc();
	return { ...pdfjs, wasmUrl: bundledWasmUrl() };
}

/**
 * A PDF's page count, read in the browser with pdf.js (imported on the first call), or `null` when the file isn't a
 * PDF pdf.js can open. Pass it as `pageCount` to `upload()` or `confirmUpload`: it's recorded as the client's hint.
 *
 * @example
 * const pageCount = (await countPdfPages(file)) ?? undefined;
 * await upload(file, { pageCount });
 */
export async function countPdfPages(file: Blob, options?: { loadPdfjs?: PdfjsLoader }): Promise<number | null> {
	const pdfjs = await (options?.loadPdfjs ?? loadPdfjs)();
	return countPages(pdfjs, file);
}
