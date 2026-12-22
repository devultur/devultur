import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { extractPdfText, type PdfOcrImage, type PdfOcrWord } from "./documents";
import { syntheticPdf, textAt } from "./synthetic-pdf";

const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}.pdf`, import.meta.url));
const readWasm = async (filename: string) =>
	readFileSync(new URL(`../node_modules/pdfjs-dist/wasm/${filename}`, import.meta.url));

/** An image, all black, in PDF units from the bottom left of the 400 × 300 page. */
const blackImage = (width: number, height: number, x: number, y: number) =>
	`q ${width} 0 0 ${height} ${x} ${y} cm BI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID 00> EI Q`;
const scan = syntheticPdf({ content: blackImage(200, 100, 20, 180) });
// 240 dpi.
const SCALE = 240 / 72;
const word = (text: string, x: number, y: number, width = 60, height = 30): PdfOcrWord => ({
	text,
	x,
	y,
	width,
	height,
});
const one = word("One", 100, 150);
const grayAt = ({ grayscale, width }: PdfOcrImage, x: number, y: number) =>
	grayscale[Math.round(y * SCALE) * width + Math.round(x * SCALE)];

// First: PDF.js and the extractor keep the decoders once they have them.
it("fails without the decoders of scanned images, which would be drawn blank, and works once it has them", async () => {
	const ocr = vi.fn(async () => [one]);
	const notWasm = async () => new TextEncoder().encode("<!doctype html>");
	for (const options of [{}, { readWasm: () => Promise.reject(new Error("offline")) }, { readWasm: notWasm }]) {
		await expect(extractPdfText(scan, { ocr, ...options })).rejects.toMatchObject({ code: "decoder_missing" });
	}
	expect(ocr).not.toHaveBeenCalled();
	await expect(extractPdfText(scan, { ocr, readWasm })).resolves.toMatchObject({ pageCount: 1 });
});

it("reads scanned pages only, with their words where they're displayed", async () => {
	const ocr = vi.fn(async (_image: PdfOcrImage) => [{ ...one, confidence: 0.9 }]);
	const { pageCount, pages } = await extractPdfText(fixture("mixed"), { ocr, readWasm });
	expect(ocr.mock.calls.map(([image]) => image.page)).toEqual([5]);
	expect(pageCount).toBe(6);
	expect(pages[4]).toMatchObject({
		ocrApplied: true,
		requiresOcr: false,
		lines: [{ text: "One", items: [{ source: "ocr", confidence: 0.9, x: 30, y: 45, width: 18, height: 9 }] }],
	});
	// Blank: nothing to read, so OCR isn't asked.
	expect(pages[5]).toMatchObject({ requiresOcr: true });
	expect(pages[5]).not.toHaveProperty("ocrApplied");
	expect(pages[0]).not.toHaveProperty("ocrApplied");
});

it("covers what the PDF already has as text, and leaves out what isn't an image", async () => {
	const content = `${blackImage(200, 100, 20, 180)} ${textAt("Header", 30, 220)} 0 0 0 rg 300 20 50 50 re f`;
	const ocr = vi.fn(async (image: PdfOcrImage) => {
		// On the image, over the header, and on the drawn square.
		expect([grayAt(image, 150, 60), grayAt(image, 40, 75), grayAt(image, 325, 255)]).toEqual([0, 255, 255]);
		return [word("Scanned", 400, 240, 150)];
	});
	const { pages } = await extractPdfText(syntheticPdf({ content }), { ocr });
	expect(ocr).toHaveBeenCalledOnce();
	const [line] = pages[0]?.lines ?? [];
	expect(line?.text).toBe("Header Scanned");
	expect(line?.items.map(({ source }) => source)).toEqual([undefined, "ocr"]);
});

it("doesn't read a digital page for its logo", async () => {
	const ocr = vi.fn(async () => [one]);
	const content = `${blackImage(60, 40, 20, 240)} ${textAt("Statement", 100, 250)}`;
	const { pages } = await extractPdfText(syntheticPdf({ content }), { ocr });
	expect(ocr).not.toHaveBeenCalled();
	expect(pages[0]?.lines.map((line) => line.text)).toEqual(["Statement"]);
});

it("reads a page whose letters are drawn as shapes", async () => {
	const ocr = vi.fn(async () => [one]);
	const { pages } = await extractPdfText(syntheticPdf({ content: "0 0 0 rg 20 200 100 40 re f" }), { ocr });
	expect(pages[0]).toMatchObject({ ocrApplied: true, lines: [{ text: "One" }] });
});

it("draws a page less sharply rather than over the limit of pixels", async () => {
	const sizes: number[][] = [];
	const ocr = async ({ width, height, grayscale }: PdfOcrImage) => {
		sizes.push([width, height]);
		expect(grayscale).toHaveLength(width * height);
		return [word("One", width / 2, height / 2, 20, 10)];
	};
	await extractPdfText(scan, { ocr });
	const { pages } = await extractPdfText(scan, { ocr, maxPixelsPerPage: 120_000 });
	const [full = [], small = []] = sizes;
	expect(full).toEqual([1334, 1000]);
	expect((small[0] ?? 0) * (small[1] ?? 0)).toBeLessThanOrEqual(120_000);
	expect(small[0]).toBeGreaterThan(395);
	expect(pages[0]?.lines[0]?.x).toBeCloseTo(200, 0);
});

it("reads only the pages asked for", async () => {
	const ocr = vi.fn(async () => [one]);
	const options = { ocr, maxPages: 2, pages: [5, 1, 5, 40] };
	const { pageCount, pages } = await extractPdfText(fixture("mixed"), options);
	expect(pageCount).toBe(6);
	expect(pages.map(({ number }) => number)).toEqual([1, 5]);
	await expect(extractPdfText(fixture("mixed"), { pages: [0] })).rejects.toThrow(RangeError);
	await expect(extractPdfText(fixture("mixed"), { maxPages: 2 })).rejects.toMatchObject({ code: "limit_exceeded" });
});

it("never gives the engine the password, nor says what failed in it", async () => {
	const logs = (["log", "warn", "error"] as const).map((level) => vi.spyOn(console, level));
	const ocr = vi.fn((_image: PdfOcrImage): Promise<PdfOcrWord[]> => {
		throw new Error("text of the page");
	});
	try {
		for (const [password, code] of [
			[undefined, "password_required"],
			["not-this-one", "incorrect_password"],
		] as const) {
			await expect(extractPdfText(fixture("protected"), { ocr, password })).rejects.toMatchObject({ code });
		}
		expect(ocr).not.toHaveBeenCalled();
		await expect(extractPdfText(scan, { ocr })).rejects.toMatchObject({
			code: "ocr_failed",
			message: "PDF extraction failed (ocr_failed)",
		});
		const [image] = ocr.mock.calls[0] ?? [];
		expect(Object.keys(image ?? {}).sort()).toEqual(["grayscale", "height", "page", "signal", "width"]);
		expect(JSON.stringify(logs.flatMap((log) => log.mock.calls))).not.toMatch(/not-this-one|text of the page/);
	} finally {
		for (const log of logs) log.mockRestore();
	}
});

it("fails on words it can't place, cuts those that stick out, and skips blank ones", async () => {
	const read = (words: unknown) => extractPdfText(scan, { ocr: async () => words as PdfOcrWord[] });
	for (const wrong of [
		null,
		[null],
		[{ ...one, x: Number.NaN }],
		[{ ...one, width: 0 }],
		[{ ...one, x: 5000 }],
		[{ ...one, confidence: 90 }],
		[{ ...one, rotation: 45 }],
		[{ ...one, text: 7 }],
	]) {
		await expect(read(wrong)).rejects.toMatchObject({ code: "ocr_failed" });
	}
	const { pages } = await read([{ ...one, x: -10 }, word(" ", 0, 0), word("", 0, 0)]);
	expect(pages[0]?.lines).toMatchObject([{ items: [{ text: "One", x: 0, width: 15 }] }]);
});

it("counts its words in the limits", async () => {
	const ocr = async () => [one, word("Two", 300, 150)];
	for (const options of [{ maxItems: 1 }, { maxCharacters: 5 }]) {
		await expect(extractPdfText(scan, { ocr, ...options })).rejects.toMatchObject({ code: "limit_exceeded" });
	}
});

it("tells the engine to stop, and doesn't wait for one that doesn't", async () => {
	const controller = new AbortController();
	const signals: AbortSignal[] = [];
	const ocr = ({ signal }: PdfOcrImage) => {
		signals.push(signal);
		if (signals.length === 1) setTimeout(() => controller.abort());
		return new Promise<PdfOcrWord[]>(() => {});
	};
	const aborted = extractPdfText(scan, { ocr, signal: controller.signal });
	await expect(aborted).rejects.toMatchObject({ code: "aborted" });
	await expect(extractPdfText(scan, { ocr, timeoutMs: 300 })).rejects.toMatchObject({ code: "timeout" });
	expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
});
