import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openPdf, type PdfjsModule } from "./pdf-render";
import { defaultPdfWasmUrl } from "./pdfjs";

// Synthetic. Page 5 is a scan in black and white (CCITT).
const bytes = new Uint8Array(readFileSync(new URL("../../core/test/fixtures/mixed.pdf", import.meta.url)));
const SCANNED_PAGE = 5;
const pdfjsFile = (name: string) => new URL(`../node_modules/pdfjs-dist/${name}`, import.meta.url);
const decoder = (name: string) => new Response(readFileSync(pdfjsFile(`wasm/${name}`)));

let copies = 0;

/**
 * The real pdf.js, as new. In a browser each document has a worker of its own; in Node they share one, which keeps the
 * decoders of the document before.
 */
async function newPdfjs(): Promise<PdfjsModule> {
	copies += 1;
	Reflect.deleteProperty(globalThis, "pdfjsWorker");
	const pdfjs: PdfjsModule = await import(`${pdfjsFile("legacy/build/pdf.mjs").href}?copy=${copies}`);
	pdfjs.GlobalWorkerOptions.workerSrc = `${pdfjsFile("legacy/build/pdf.worker.mjs").href}?copy=${copies}`;
	return pdfjs;
}

interface NodeDocument {
	canvasFactory: { create(width: number, height: number): { canvas: HTMLCanvasElement } };
}

/** Draws the scan with the real pdf.js, and says whether there's any ink on the page. */
async function drawScan(options: Parameters<typeof openPdf>[2]): Promise<{ hasInk: boolean }> {
	const task = openPdf(await newPdfjs(), bytes, options);
	try {
		const pdf = await task.promise;
		const page = await pdf.getPage(SCANNED_PAGE);
		const viewport = page.getViewport({ scale: 1 });
		const { canvas } = (pdf as unknown as NodeDocument).canvasFactory.create(viewport.width, viewport.height);
		await page.render({ canvas, viewport }).promise;
		const { data } = canvas.getContext("2d")!.getImageData(0, 0, viewport.width, viewport.height);
		return { hasInk: data.some((value, index) => index % 4 === 0 && value < 128) };
	} finally {
		await task.destroy();
	}
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("a scanned page", () => {
	it.each([
		["the default", defaultPdfWasmUrl(), defaultPdfWasmUrl()["jbig2.wasm"]],
		["a folder", "/pdfjs/wasm/", "/pdfjs/wasm/jbig2.wasm"],
		["one URL per file", { "jbig2.wasm": "/assets/jbig2-3f2a.wasm" }, "/assets/jbig2-3f2a.wasm"],
	])("is drawn with its decoder, given %s", async (_name, wasmUrl, url) => {
		const fetchMock = vi.fn(async (_url: string) => decoder("jbig2.wasm"));
		vi.stubGlobal("fetch", fetchMock);
		const onMissingDecoder = vi.fn();

		expect(await drawScan({ wasmUrl, onMissingDecoder })).toEqual({ hasInk: true });
		expect(fetchMock.mock.calls).toEqual([[url]]);
		expect(onMissingDecoder).not.toHaveBeenCalled();
	});

	it.each([
		["isn't there", async () => new Response(null, { status: 404 })],
		["is the app's HTML", async () => new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } })],
		["can't be reached", async () => Promise.reject(new TypeError("Failed to fetch"))],
	])("says so when the decoder %s, instead of leaving a blank page", async (_name, answer) => {
		vi.stubGlobal("fetch", vi.fn(answer));
		const onMissingDecoder = vi.fn();

		expect(await drawScan({ wasmUrl: "/pdfjs/wasm/", onMissingDecoder })).toEqual({ hasInk: false });
		expect(onMissingDecoder).toHaveBeenCalledOnce();
		expect(onMissingDecoder.mock.calls[0]![0].message).toBe(
			"pdf.js couldn't load jbig2.wasm, which this PDF's images need, from /pdfjs/wasm/jbig2.wasm. Set `wasmUrl` on `PdfPreviewProvider`.",
		);
	});

	it("says so when nobody said where the decoders are", async () => {
		const onMissingDecoder = vi.fn();

		expect(await drawScan({ onMissingDecoder })).toEqual({ hasInk: false });
		expect(onMissingDecoder.mock.calls[0]![0].message).toBe(
			"pdf.js couldn't load jbig2.wasm, which this PDF's images need. Set `wasmUrl` on `PdfPreviewProvider`.",
		);
	});
});
