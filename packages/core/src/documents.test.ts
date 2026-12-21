import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { extractPdfText } from "./documents";

// Synthetic text, three rotated copies, a monochrome CCITT scan and a blank page.
const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}.pdf`, import.meta.url));
const bytes = fixture("mixed");

it("extracts native text without transferring the input and flags image-only or empty pages", async () => {
	const before = Buffer.from(bytes);
	const result = await extractPdfText(bytes);
	expect(bytes).toEqual(before);
	expect(result.pageCount).toBe(6);
	expect(result.pages.map((page) => page.requiresOcr)).toEqual([false, false, false, false, true, true]);
	expect(result.pages[0].lines[0].text).toBe("Sample 01");
	expect(
		result.pages[0].lines.flatMap((line) => line.items).some((item) => item.text === "123,45" && item.x > 150),
	).toBe(true);
	expect(result.pages[4].lines).toEqual([]);
});

it("keeps every box in the displayed page after rotation", async () => {
	const { pages } = await extractPdfText(bytes);
	expect(pages.slice(0, 4).map((p) => [p.number, p.width, p.height, p.rotation])).toEqual([
		[1, 320, 240, 0],
		[2, 240, 320, 90],
		[3, 320, 240, 180],
		[4, 240, 320, 270],
	]);
	const [original, right, half, left] = pages.map((p) => p.lines[0]);
	expect(original.x).toBeCloseTo(20);
	expect(right.y).toBeCloseTo(original.x);
	expect(right.x + right.width).toBeCloseTo(240 - original.y);
	expect(half.x + half.width).toBeCloseTo(320 - original.x);
	expect(left.x).toBeCloseTo(original.y);
	expect(left.y + left.height).toBeCloseTo(320 - original.x);
});
it("opens protected documents only with a supplied password, without retaining it", async () => {
	const encrypted = fixture("protected");
	await expect(extractPdfText(encrypted)).rejects.toMatchObject({ code: "password_required" });
	await expect(extractPdfText(encrypted, { password: "wrong" })).rejects.toMatchObject({ code: "incorrect_password" });
	const result = await extractPdfText(encrypted, { password: "test-only" });
	expect(result.pages[0].lines[0].text).toBe("Sample 01");
	expect(JSON.stringify(result)).not.toContain("test-only");
	await expect(extractPdfText(encrypted)).rejects.toMatchObject({ code: "password_required" });
});
it.each([
	{ maxBytes: 5 },
	{ maxPages: 2 },
	{ maxItems: 1 },
	{ maxCharacters: 3 },
])("rejects the whole result at a limit %o", async (options) => {
	await expect(extractPdfText(bytes, options)).rejects.toMatchObject({ code: "limit_exceeded" });
});
it("can stop an active extraction", async () => {
	const controller = new AbortController();
	const pending = extractPdfText(bytes, { signal: controller.signal });
	controller.abort();
	await expect(pending).rejects.toMatchObject({ code: "aborted" });
});
it("refuses invalid limits and malformed PDFs", async () => {
	await expect(extractPdfText(bytes, { maxPages: NaN })).rejects.toThrow(RangeError);
	await expect(extractPdfText(new Uint8Array(0))).rejects.toMatchObject({ code: "invalid_pdf" });
});

it("renders actual ink on the CCITT page before handing it to an OCR adapter", async () => {
	const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const { fileURLToPath } = await import("node:url");
	const wasmUrl = fileURLToPath(new URL("../node_modules/pdfjs-dist/wasm/", import.meta.url));
	const task = getDocument({ data: new Uint8Array(bytes), wasmUrl, stopAtErrors: true });
	try {
		const pdf = await task.promise;
		const page = await pdf.getPage(5);
		const viewport = page.getViewport({ scale: 1 });
		const factory = pdf.canvasFactory as {
			create(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
		};
		const target = factory.create(viewport.width, viewport.height);
		await page.render({ canvas: target.canvas, viewport }).promise;
		const pixels = target.context.getImageData(20, 20, 100, 100).data;
		expect(pixels.some((value: number) => value < 128)).toBe(true);
		expect(pixels.some((value: number, index: number) => index % 4 === 0 && value > 200)).toBe(true);
	} finally {
		await task.destroy();
	}
});
