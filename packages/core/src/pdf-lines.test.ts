import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { extractPdfText, type PdfTextOptions } from "./documents";
import { form, japaneseFont, syntheticPdf, textAt } from "./synthetic-pdf";

const read = async (bytes: Uint8Array, options?: PdfTextOptions) => {
	const [page] = (await extractPdfText(bytes, options)).pages;
	if (!page) throw new Error("no page");
	return page;
};
const textsOf = async (bytes: Uint8Array) => (await read(bytes)).lines.map((line) => line.text);

describe("the rows of a page", () => {
	const rows = [
		textAt("Coffee", 40, 200),
		textAt("1.20", 300, 200),
		textAt("Lunch", 40, 180),
		textAt("9.50", 300, 180),
	] as const;
	const [coffee, coffeeAmount, lunch, lunchAmount] = rows;

	it.each([
		["row by row", rows],
		["a column at a time", [coffee, lunch, coffeeAmount, lunchAmount]],
		["from the bottom", [lunchAmount, lunch, coffeeAmount, coffee]],
	])("keep each amount with its row, drawn %s", async (_order, drawn) => {
		expect(await textsOf(syntheticPdf({ content: drawn.join("\n") }))).toEqual(["Coffee 1.20", "Lunch 9.50"]);
	});

	it("keep it when every cell is a form of its own, columns first", async () => {
		const cells = [coffee, lunch, coffeeAmount, lunchAmount];
		const bytes = syntheticPdf(
			{ content: "/A Do /B Do /C Do /D Do", xObjects: "/A 6 0 R /B 7 0 R /C 8 0 R /D 9 0 R" },
			cells.map(form),
		);
		expect(await textsOf(bytes)).toEqual(["Coffee 1.20", "Lunch 9.50"]);
	});

	it.each([0, 90, 180, 270])("are the same with the page rotated %i°", async (rotation) => {
		const bytes = syntheticPdf({ content: rows.join("\n"), page: `/Rotate ${rotation}` });
		const lines = (await read(bytes)).lines.map((line) => line.text);
		expect(lines.sort()).toEqual(["Coffee 1.20", "Lunch 9.50"]);
	});

	it("stay apart when they're as close as print gets, and take in a smaller or a raised piece", async () => {
		const content = [
			textAt("Total", 40, 200, 10),
			textAt("1.200,50", 300, 201, 8),
			textAt("2", 90, 203, 6),
			textAt("Saldo", 40, 191, 10),
			textAt("30,00", 300, 191, 8),
		];
		expect(await textsOf(syntheticPdf({ content: content.join("\n") }))).toEqual(["Total 2 1.200,50", "Saldo 30,00"]);
	});

	it("join the pieces of a word and part everything else", async () => {
		// "1.2" is 16.68 points wide at 12: the rest of the amount follows it, and another cell doesn't.
		const content = [textAt("1.2", 100, 200), textAt("34,50", 116.7, 200), textAt("7,00", 160, 200)];
		expect(await textsOf(syntheticPdf({ content: content.join("\n") }))).toEqual(["1.234,50 7,00"]);
	});

	it("count a bold made by drawing twice once, and never fuse amounts printed over each other", async () => {
		const bold = [textAt("1.20", 100, 200), textAt("1.20", 100.4, 200)];
		expect(await textsOf(syntheticPdf({ content: bold.join("\n") }))).toEqual(["1.20"]);
		const overprinted = [textAt("1.20", 100, 200), textAt("9.50", 108, 200)];
		expect(await textsOf(syntheticPdf({ content: overprinted.join("\n") }))).toEqual(["1.20 9.50"]);
	});

	it("keep rotated text, a stamp down the margin, out of the rows it crosses", async () => {
		const stamp = "BT /F1 12 Tf 0 1 -1 0 200 190 Tm (COPIA) Tj ET";
		expect((await textsOf(syntheticPdf({ content: [...rows, stamp].join("\n") }))).sort()).toEqual([
			"COPIA",
			"Coffee 1.20",
			"Lunch 9.50",
		]);
	});
});

describe("the box of a piece of text", () => {
	const boxOf = async (content: string, page = "") => {
		const item = (await read(syntheticPdf({ content, page }))).lines[0]?.items[0];
		if (!item) throw new Error("no text");
		return [item.x, item.y, item.x + item.width, item.y + item.height].map(Math.round);
	};

	// "12345" at 20 points is 55.6 wide. The page is 300 high.
	it.each([
		["upright", "1 0 0 1 100 100 Tm", [100, 180, 156, 200]],
		["upside down", "-1 0 0 -1 100 100 Tm", [44, 200, 100, 220]],
		["mirrored left to right", "-1 0 0 1 100 100 Tm", [44, 180, 100, 200]],
		["mirrored top to bottom", "1 0 0 -1 100 100 Tm", [100, 200, 156, 220]],
		["turned a quarter", "0 1 -1 0 100 100 Tm", [80, 144, 100, 200]],
		["stretched", "2 0 0 1 100 100 Tm", [100, 180, 211, 200]],
	])("covers it %s", async (_name, matrix, box) => {
		expect(await boxOf(`BT /F1 20 Tf ${matrix} (12345) Tj ET`)).toEqual(box);
	});

	it("counts the page's own unit and crop", async () => {
		const content = "BT /F1 20 Tf 1 0 0 1 100 100 Tm (12345) Tj ET";
		expect(await boxOf(content, "/UserUnit 2")).toEqual([200, 360, 311, 400]);
		expect(await boxOf(content, "/CropBox [50 50 250 250]")).toEqual([50, 130, 106, 150]);
	});

	const cMaps = new URL("../node_modules/pdfjs-dist/cmaps/", import.meta.url);
	const readCMap = (filename: string) => readFile(new URL(filename, cMaps));
	const japanese = (cMap: string, matrix: string) =>
		syntheticPdf(
			{
				content: `${textAt("Invoice", 40, 280)}\nBT /F2 20 Tf ${matrix} <9280884C003100320033> Tj ET`,
				fonts: "/F2 6 0 R",
			},
			japaneseFont(cMap, 7),
		);

	it("runs down from its point in vertical writing", async () => {
		const page = await read(japanese("UniJIS-UTF16-V", "1 0 0 1 100 200 Tm"), { readCMap });
		const column = page.lines.find((line) => line.text.includes("123"));
		expect(column?.text).toBe("銀行123");
		expect(column?.items[0]?.direction).toBe("ttb");
		expect([column?.x, column?.y, column?.width, column?.height].map((side) => Math.round(side ?? 0))).toEqual([
			90, 100, 20, 100,
		]);
	});

	it("reads a font through its CMap, and fails rather than drop its text without it", async () => {
		const bytes = japanese("UniJIS-UTF16-H", "1 0 0 1 100 200 Tm");
		expect((await read(bytes, { readCMap })).lines.map((line) => line.text)).toEqual(["Invoice", "銀行123"]);
		await expect(extractPdfText(bytes)).rejects.toMatchObject({ code: "cmap_missing" });
		await expect(extractPdfText(bytes, { readCMap: async () => Promise.reject(new Error("offline")) })).rejects.toThrow(
			"PDF extraction failed (cmap_missing)",
		);
	});
});
