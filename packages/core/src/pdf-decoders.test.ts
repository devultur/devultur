import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { extractPdfText } from "./documents";
import { syntheticPdf, textAt } from "./synthetic-pdf";

// A file of its own: PDF.js keeps what it learns of its decoders for good, so this must be the first image it decodes.

/** A black CCITT Group 4 image under a header the PDF has as text. */
const fax = [
	"q 300 0 0 150 20 20 cm BI /W 64 /H 64 /BPC 1 /CS /G /F [/AHx /CCF]",
	"/DP [null << /K -1 /Columns 64 /Rows 64 /BlackIs1 true >>] ID ffffffffffffffff001001> EI Q",
	textAt("Header", 30, 250),
].join(" ");
const JBIG2 = new URL("../node_modules/pdfjs-dist/wasm/", import.meta.url);

it("has the decoders before it looks for images, so the first scan isn't taken for a blank one", async () => {
	const ocr = vi.fn(async () => [{ text: "Scanned", x: 100, y: 500, width: 100, height: 30 }]);
	const readWasm = vi.fn((filename: string) => readFile(new URL(filename, JBIG2)));
	for (let time = 0; time < 2; time++) {
		const { pages } = await extractPdfText(syntheticPdf({ content: fax }), { ocr, readWasm });
		expect(pages[0]).toMatchObject({ ocrApplied: true, requiresOcr: false });
		expect(pages[0]?.lines.map((line) => line.text)).toEqual(["Header", "Scanned"]);
	}
	expect(readWasm.mock.calls.flat().sort()).toEqual(["jbig2.wasm", "openjpeg.wasm"]);
});
