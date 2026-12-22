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

	const textOf = async (...content: string[]) => await textsOf(syntheticPdf({ content: content.join("\n") }));

	it("part an amount from the next one unless they're one word drawn in pieces", async () => {
		// A space of its own, however thin.
		expect(await textOf("BT /F1 12 Tf 100 200 Td (1.20) Tj /F1 3 Tf ( ) Tj /F1 12 Tf (9.50) Tj ET")).toEqual([
			"1.20 9.50",
		]);
		// Two points over each other: "1.20" ends at 123.4.
		const cells = [textAt("1.20", 100, 200), textAt("9.50", 121, 200)].map(form);
		const over = syntheticPdf({ content: "/A Do /B Do", xObjects: "/A 6 0 R /B 7 0 R" }, cells);
		expect(await textsOf(over)).toEqual(["1.20 9.50"]);
		// Off the baseline, whatever its size: a power.
		expect(await textOf(textAt("10", 100, 200), textAt("2", 113.4, 204))).toEqual(["10 2"]);
		// Cells with only a rule between them, and two whole amounts that touch.
		for (const x of [124, 123.35]) {
			const [one, other] = [textAt("1.20", 100, 200), textAt("9.50", x, 200)].map(form);
			const ruled = { content: "/A Do /B Do", xObjects: "/A 6 0 R /B 7 0 R" };
			expect(await textsOf(syntheticPdf(ruled, [one ?? "", other ?? ""]))).toEqual(["1.20 9.50"]);
		}
		// Whole numbers too, half a point apart: "100" is 20 wide.
		const units = [textAt("100", 100, 200), textAt("250", 120.7, 200)].map(form);
		const beside = syntheticPdf({ content: "/A Do /B Do", xObjects: "/A 6 0 R /B 7 0 R" }, units);
		expect(await textsOf(beside)).toEqual(["100 250"]);
		// A change of size in a number, but not in a word: small capitals.
		expect(await textOf(textAt("1.20", 100, 200), textAt("9.50", 123.35, 200, 9))).toEqual(["1.20 9.50"]);
		expect(await textOf(textAt("T", 100, 200), textAt("OTAL", 107.3, 200, 9))).toEqual(["TOTAL"]);
	});

	it.each([
		202, 203, 204, 206,
	])("keep a footnote's number in its row and out of the amount, raised to %i", async (y) => {
		expect(await textOf(textAt("Total", 40, 200), textAt("123.45", 300, 200), textAt("1", 337, y, 6))).toEqual([
			"Total 123.45 1",
		]);
	});

	it("keep raised cents with their price, not with the line above", async () => {
		const prices = [textAt("2", 300, 215, 18), textAt("3", 300, 200, 18)];
		const cents = [textAt("49", 310, 225, 10), textAt("99", 310, 210, 10)];
		const names = [textAt("Tea", 40, 215), textAt("Milk", 40, 200)];
		expect(await textOf(...names, ...prices, ...cents)).toEqual(["Tea 2 49", "Milk 3 99"]);
	});

	it("keep a small sign with the large total it's centered on", async () => {
		expect(await textOf(textAt("-", 296, 200, 10), textAt("900", 300, 194, 26))).toEqual(["- 900"]);
		expect(await textOf(textAt("$", 293, 203, 10), textAt("900", 300, 194, 26))).toEqual(["$ 900"]);
	});

	it("center a small label on its large total, and leave the row above it whole", async () => {
		expect(await textOf(textAt("Total", 40, 200, 10), textAt("-", 296, 200, 10), textAt("900", 300, 194, 26))).toEqual([
			"Total - 900",
		]);
		const shipping = [textAt("Shipping", 40, 211), textAt("12.30", 300, 212, 9)];
		const total = [textAt("TOTAL", 220, 200, 22), textAt("300", 330, 200, 22)];
		expect(await textOf(...shipping, ...total)).toEqual(["Shipping 12.30", "TOTAL 300"]);
		const discount = [textAt("Discount", 40, 211, 10), textAt("-", 316, 211, 10), textAt("5", 340, 211, 10)];
		expect(await textOf(...discount, textAt("Due", 40, 200, 20), textAt("900", 320, 200, 20))).toEqual([
			"Discount - 5",
			"Due 900",
		]);
	});

	it("keep two small rows apart beside one large total", async () => {
		const small = [textAt("Subtotal", 40, 210, 9), textAt("10.00", 120, 210, 9), textAt("Tax", 40, 200, 9)];
		const content = [...small, textAt("0.80", 120, 200, 9), textAt("10.80", 270, 200, 32)];
		expect((await textOf(...content)).sort()).toEqual(["Subtotal 10.00", "Tax 0.80 10.80"]);
		// Nor when a label could be a currency's code.
		const tax = [textAt("TAX", 40, 212, 8), textAt("0.80", 120, 212, 8)];
		const fees = [textAt("Fees", 40, 200, 8), textAt("1.00", 120, 200, 8), textAt("11.80", 270, 200, 32)];
		expect((await textOf(...tax, ...fees)).sort()).toEqual(["Fees 1.00 11.80", "TAX 0.80"]);
	});

	it("keep a price tag whole, its currency and cents raised", async () => {
		const tag = [textAt("USD", 275, 210, 10), textAt("2", 300, 200, 24), textAt("99", 314, 210, 12)];
		expect(await textOf(textAt("Milk", 40, 200), ...tag)).toEqual(["Milk USD 2 99"]);
	});

	it("keep a straight table to itself under headers a hair askew", async () => {
		const table = [
			textAt("Tea", 20, 200, 8),
			textAt("9.50", 740, 200, 8),
			textAt("Coffee", 20, 192, 8),
			textAt("1.20", 740, 192, 8),
		];
		const askew = (text: string, y: number, slope: number) =>
			`BT /F1 12 Tf 1 ${slope} ${-slope} 1 20 ${y} Tm (${text}) Tj ET`;
		const headers = [askew("Customer invoice", 270, 0.008), askew("Payment due on receipt", 240, 0.008)];
		const bytes = syntheticPdf({
			content: [...headers, ...table].join("\n"),
			page: "/CropBox [0 0 800 300] /MediaBox [0 0 800 300]",
		});
		expect(await textsOf(bytes)).toEqual(["Customer invoice", "Payment due on receipt", "Tea 9.50", "Coffee 1.20"]);
	});

	it("leave small lines beside a large one in rows of their own", async () => {
		const small = [textAt("Calle 1", 40, 207, 6), textAt("Piso 2", 40, 200, 6)];
		expect(await textOf(...small, textAt("900", 300, 200, 14))).toEqual(["Piso 2 900", "Calle 1"]);
	});

	it("keep every letter of a word drawn one by one", async () => {
		const letters = [textAt("B", 100, 200), textAt("i", 108, 200), textAt("l", 110.6, 200), textAt("l", 113.2, 200)];
		expect(await textOf(...letters)).toEqual(["Bill"]);
	});

	const turnedAt = (text: string, x: number, y: number, slope: number) =>
		`BT /F1 12 Tf 1 ${slope} ${-slope} 1 ${x} ${y} Tm (${text}) Tj ET`;

	it("hold when the page is slightly askew, whatever is printed over it", async () => {
		const cells = [
			["Lunch", 25, 200],
			["9.50", 320, 200],
			["Coffee", 25, 188],
			["1.20", 320, 188],
		] as const;
		const expected = ["Coffee 1.20", "Lunch 9.50"];
		const header = textAt("Customer invoice for December", 25, 270, 18);
		const scan = cells.map(([text, x, y]) => turnedAt(text, x - y * 0.05, y + x * 0.05, 0.05));
		expect((await textOf(...scan)).sort()).toEqual(expected);
		expect((await textOf(header, ...scan)).sort()).toEqual([expected[0], "Customer invoice for December", expected[1]]);
		// Text at another angle has no row to share: better on its own than in the wrong one.
		const amounts = cells.map(([text, x, y]) => turnedAt(text, x, y, x > 100 ? 0.05 : 0));
		expect((await textOf(...amounts)).sort()).toEqual(["1.20", "9.50", "Coffee", "Lunch"]);
	});

	it("measure as many pieces as the limits allow", async () => {
		const pieces = Array.from({ length: 35_000 }, () => "1 0 0 1 20 200 Tm (1) Tj 1 0 0 1 20 200 Tm (2) Tj");
		const [line] = (await read(syntheticPdf({ content: `BT /F1 12 Tf ${pieces.join(" ")} ET` }))).lines;
		expect(line?.x).toBe(20);
	}, 20_000);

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
		// What a server says instead of the file, with a 200.
		for (const answer of ["<html>Not Found</html>", ""]) {
			const readPage = async () => new TextEncoder().encode(answer);
			await expect(extractPdfText(bytes, { readCMap: readPage })).rejects.toMatchObject({ code: "cmap_missing" });
		}
		await expect(extractPdfText(bytes, { readCMap: async () => Promise.reject(new Error("offline")) })).rejects.toThrow(
			"PDF extraction failed (cmap_missing)",
		);
	});
});
