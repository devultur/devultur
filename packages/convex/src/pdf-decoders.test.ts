import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decoderFactory } from "./pdf-decoders";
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

type Wrap = (pdfjs: PdfjsModule) => PdfjsModule;

/** Draws the scan with the real pdf.js, and says whether there's any ink on the page. */
async function drawScan(
	options: Parameters<typeof openPdf>[2],
	wrap: Wrap = (pdfjs) => pdfjs,
): Promise<{ hasInk: boolean }> {
	const task = openPdf(wrap(await newPdfjs()), bytes, options);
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
	vi.restoreAllMocks();
});

describe("a scanned page", () => {
	it.each([
		["the default", defaultPdfWasmUrl(), defaultPdfWasmUrl()["jbig2.wasm"]],
		["a folder", "/pdfjs/wasm/", "/pdfjs/wasm/jbig2.wasm"],
		["a folder without its final slash", "/pdfjs/wasm", "/pdfjs/wasm/jbig2.wasm"],
		["one URL per file", { "jbig2.wasm": "/assets/jbig2-3f2a.wasm" }, "/assets/jbig2-3f2a.wasm"],
	])("is drawn with its decoder, given %s", async (_name, wasmUrl, url) => {
		const fetchMock = vi.fn(async (_url: string) => decoder("jbig2.wasm"));
		vi.stubGlobal("fetch", fetchMock);
		const onMissingDecoder = vi.fn();

		expect(await drawScan({ wasmUrl, onMissingDecoder })).toEqual({ hasInk: true });
		expect(fetchMock.mock.calls).toEqual([[url]]);
		expect(onMissingDecoder).not.toHaveBeenCalled();
	});

	const folder = "/pdfjs/wasm/";
	it.each<[string, Wrap]>([
		["comes with the module", (pdfjs) => ({ ...pdfjs, wasmUrl: folder })],
		[
			"is added by the app's loader",
			(pdfjs) => ({
				...pdfjs,
				getDocument: (source) => pdfjs.getDocument({ ...source, wasmUrl: folder } as typeof source),
			}),
		],
		[
			"is added by the app's loader, before our options",
			(pdfjs) => ({
				...pdfjs,
				getDocument: (source) => pdfjs.getDocument({ wasmUrl: folder, ...source } as typeof source),
			}),
		],
	])("is drawn when the folder %s", async (_name, wrap) => {
		const fetchMock = vi.fn(async (_url: string) => decoder("jbig2.wasm"));
		vi.stubGlobal("fetch", fetchMock);
		const onMissingDecoder = vi.fn();

		// An unset environment variable is an empty string: like no option.
		expect(await drawScan({ wasmUrl: "", onMissingDecoder }, wrap)).toEqual({ hasInk: true });
		expect(fetchMock.mock.calls).toEqual([["/pdfjs/wasm/jbig2.wasm"]]);
		expect(onMissingDecoder).not.toHaveBeenCalled();
	});

	it("is drawn by the JavaScript decoder of the folder where WebAssembly is off", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => decoder("jbig2.wasm")),
		);
		vi.spyOn(WebAssembly, "instantiate").mockRejectedValue(new WebAssembly.CompileError("Blocked by the CSP"));

		expect(await drawScan({ wasmUrl: pdfjsFile("wasm/").href })).toEqual({ hasInk: true });
		expect(WebAssembly.instantiate).toHaveBeenCalled();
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

describe("pdf.js's other files", () => {
	it("come from the folder that the app's loader gives, if any", async () => {
		const fetchMock = vi.fn(async (_url: string) => new Response(new Uint8Array([1, 2])));
		vi.stubGlobal("fetch", fetchMock);
		const onMissingDecoder = vi.fn();
		const Factory = decoderFactory(undefined, onMissingDecoder);
		const map = { kind: "cMapUrl", filename: "UniGB-UCS2-H.bcmap" };

		expect(await new Factory({ cMapUrl: "/pdfjs/cmaps/" }).fetch(map)).toEqual(new Uint8Array([1, 2]));
		expect(fetchMock.mock.calls).toEqual([["/pdfjs/cmaps/UniGB-UCS2-H.bcmap"]]);
		await expect(new Factory({ cMapUrl: null }).fetch(map)).rejects.toThrow("UniGB-UCS2-H.bcmap isn't available");
		expect(onMissingDecoder).not.toHaveBeenCalled();
	});
});
