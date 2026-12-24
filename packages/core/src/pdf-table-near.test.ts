// Columns so close that only the rest of the page tells a number, a sign or an empty cell from what's beside it.
import { describe, expect, it } from "vitest";
import { type PdfTextItem, type PdfTextPage, reconstructPdfTable } from "./documents";

const widthsIn = (widths: Record<string, number>, digit: number) => (text: string) =>
	[...text].reduce((sum, letter) => sum + 10 * (widths[letter] ?? digit), 0);
const DEJAVU = widthsIn({ " ": 0.318, ",": 0.318, "%": 0.95 }, 0.636);
const VERDANA_BOLD = widthsIn({ " ": 0.342, ",": 0.361, "/": 0.689 }, 0.711);
const widthOf = (text: string) => [...text].reduce((sum, letter) => sum + (/[ .,]/.test(letter) ? 2.8 : 5.6), 0);

/**
 * Rows of 10-point text as PDF.js gives it, what is less than 0.6 ems apart as one. Numbers are given by their end.
 */
function pageOf(rows: [text: string, x: number][][], widthIn = widthOf): PdfTextPage {
	const lines = rows.map((cells, index) => {
		const items: PdfTextItem[] = [];
		for (const [text, at] of cells) {
			const width = widthIn(text);
			const x = /^\p{L}/u.test(text) ? at : at - width;
			const last = items.at(-1);
			if (last && x - (last.x + last.width) < 6) {
				last.text += ` ${text}`;
				last.width = x + width - last.x;
			} else items.push({ text, x, y: index * 14, width, height: 10, direction: "ltr" });
		}
		return { text: "", x: 0, y: 0, width: 0, height: 0, items };
	});
	return { number: 1, width: 600, height: 800, rotation: 0, requiresOcr: false, lines };
}
const textsOf = (page: PdfTextPage) =>
	reconstructPdfTable(page)?.rows.map((row) => row.map((cell) => cell?.text ?? null));

it.each([
	["cents", 1, ["495 614,57", "1 850,00", "310 400,00", "12 500,00"]],
	["cents", 1.144, ["495 614,57", "1 850,00", "310 400,00", "12 500,00"]],
	["cents", 1.28, ["495 614,57", "1 850,00", "310 400,00", "12 500,00"]],
	["whole amounts", 1.144, ["495 614", "1 850", "310 400", "12 500"]],
	["whole amounts", 1.28, ["495 614", "1 850", "310 400", "12 500"]],
])("parts a quantity from a price that nearly fills its column: %s in letters %f as wide", (_, wide, prices) => {
	const widthIn = (text: string) => widthOf(text) * wide;
	const priceEnd = 106.3 + widthIn(prices[0] ?? "");
	const rows = prices.map((price, index): [string, number][] => {
		const total: [string, number] = [`${index + 7} 434 218,55`, priceEnd + 100];
		return [["Producto", 20], [String(15 + index), 100], [price, priceEnd], total];
	});
	expect(textsOf(pageOf(rows, widthIn))).toEqual(
		prices.map((price, index) => ["Producto", String(15 + index), price, `${index + 7} 434 218,55`]),
	);
});

it.each([
	["a tax with cents", DEJAVU, "Producto", ["495 614,57", "310 400,00", "725 000,00"], "19,00%"],
	["dates and whole amounts", VERDANA_BOLD, "04/11", ["495", "310", "725"], "7425"],
])("doesn't take a font for a monospaced one by its other signs: %s", (_, widthIn, first, prices, last) => {
	const priceEnd = 106.3 + widthIn(prices[0] ?? "");
	const rows = prices.map((price, index): [string, number][] => {
		return [
			[first, first === "04/11" ? 60 : 20],
			[String(15 + index), 100],
			[price, priceEnd],
			[last, priceEnd + 60],
		];
	});
	expect(textsOf(pageOf(rows, widthIn))).toEqual(
		prices.map((price, index) => [first, String(15 + index), price, last]),
	);
});

it("doesn't make balances negative for the dashes of an empty column that the summary's balances lack", () => {
	const summary = ["Inicial", "Final", "Promedio"].map((text): [string, number][] => {
		return [
			[text, 20],
			["16.900.000,00", 300],
		];
	});
	const movements = Array.from({ length: 9 }, (_, index): [string, number][] => {
		return [
			["Pago", 20],
			[`${index + 1}.600,00`, 150],
			[`- 16.65${index}.760,50`, 300],
		];
	});
	const table = textsOf(pageOf([...summary, ...movements]));
	expect(table?.flat().filter((text) => text?.startsWith("- "))).toEqual([]);
	expect(table?.flat()).toContain("16.652.760,50");
});

it("tells the dash of an empty cell from a sign when currencies are at the left of their column", () => {
	const amounts = ["12.500,00", "8,50", "1.250,00", "99.000,00", "310,00", "7.400,00"];
	const rows = amounts.map((amount, index): [string, number][] => {
		const cell: [string, number][] = index % 2 ? [["-", 155]] : [];
		return [["Pago", 20], ...cell, ["$", 165.6], [amount, 230]];
	});
	const table = textsOf(pageOf(rows));
	expect(table?.map((row) => row.filter((text) => text?.startsWith("-")))).toEqual(
		amounts.map((_, index) => (index % 2 ? ["-"] : [])),
	);
});

it("knows an empty cell's dash under amounts that end in a currency or a mark", () => {
	const amounts = ["12.500,00", "1.250,00", "850.000,00", "99,00", "3.400,50", "1.234.567,89", "45.000,00", "720,10"];
	for (const ending of ["CR", "USD"]) {
		for (const each of [2, 3]) {
			const rows = amounts.map((amount, index): [string, number][] => {
				const balance = `16.70${index}.760,50 ${ending}`;
				const creditEnd = 318 - widthOf(balance) - 4.5;
				if (index % each > 0)
					return [
						["Pago", 20],
						[`${amount} ${ending}`, 150],
						["-", creditEnd],
						[balance, 318],
					];
				return [
					["Pago", 20],
					["-", 150],
					[`${amount} ${ending}`, creditEnd],
					[balance, 318],
				];
			});
			const table = textsOf(pageOf(rows));
			expect(
				table?.flat().filter((text) => text && /^- .*\d/.test(text)),
				ending,
			).toEqual([]);
		}
	}
});

it("keeps whole the amounts of a font with spaces wider than what PDF.js gives as one text", () => {
	const letter = 7.2;
	const lines = ["1 234 567,89", "12 500,00", "850 000,00", "9 437 218,55"].map((amount, index) => {
		let x = 300 - amount.length * letter;
		const items = amount.split(" ").map((text): PdfTextItem => {
			const item = { text, x, y: index * 14, width: text.length * letter, height: 10, direction: "ltr" as const };
			x += (text.length + 1) * letter;
			return item;
		});
		const date: PdfTextItem = { ...{ text: "04/11", x: 20, y: index * 14 }, width: 36, height: 10, direction: "ltr" };
		return { text: "", x: 0, y: 0, width: 0, height: 0, items: [date, ...items] };
	});
	const page: PdfTextPage = { number: 1, width: 600, height: 800, rotation: 0, requiresOcr: false, lines };
	expect(textsOf(page)?.map((row) => row.at(-1))).toEqual(["1 234 567,89", "12 500,00", "850 000,00", "9 437 218,55"]);
});

it("leaves the dash of a zero with its currency, not with the next amount", () => {
	const table = textsOf(
		pageOf([
			[
				["Producto", 20],
				["$ 12.500,00", 150],
				["$ 3.400,00", 230],
				["$ 15.900,00", 318],
			],
			[
				["Producto", 20],
				["$ 12.500,00", 150],
				["$ -", 252.2],
				["$ 283.477,75", 318],
			],
		]),
	);
	expect(table?.[1]?.at(-1)).toBe("$ 283.477,75");
});

describe("Courier fitted to a pitch", () => {
	const amounts = ["559 687,79", "1 850,00", "310 400,00", "12 500,00", "725 000,00", "850 000,00"];
	/** PDF.js leaves out what is added after the last letter. */
	function fittedPage(added: number, foreign: PdfTextItem[] = []): PdfTextPage {
		const letter = 4.8 + added;
		const lines = amounts.map((amount, index) => {
			const cells: [string, number][] = [
				["Producto", 0],
				[String(25 - index), 18],
			];
			let column = 36 - amount.length;
			for (const group of amount.split(" ")) {
				cells.push([group, column]);
				column += group.length + 1;
			}
			const items = cells.map(([text, at]): PdfTextItem => {
				const width = text.length * letter - added;
				return { text, x: 20 + at * letter, y: 40 + index * 12, width, height: 8, direction: "ltr" };
			});
			return { text: "", x: 0, y: 0, width: 0, height: 0, items };
		});
		const heading = { text: "", x: 0, y: 0, width: 0, height: 0, items: foreign };
		const page = { number: 1, width: 600, height: 800, rotation: 0, requiresOcr: false };
		return { ...page, lines: foreign.length > 0 ? [heading, ...lines] : lines };
	}

	it.each([0, 0.048, 0.119, 0.16])("keeps its amounts whole with %f points between letters", (added) => {
		expect(textsOf(fittedPage(added))?.map((row) => row.at(-1))).toEqual(amounts);
	});

	it.each([
		["another font", "12345678901", 5.56, 0.119],
		["another size", "12345678901", 6, 0.119],
		["another size", "12345678901", 6, 0.0649],
		["a wide bold font", "123456789", 6.37, 0.28],
	])("keeps them whole under an account number in %s", (_, text, digit, added) => {
		const width = text.length * digit;
		const account: PdfTextItem = { text, x: 120, y: 10, width, height: 10, direction: "ltr" };
		const table = textsOf(fittedPage(added, [account]));
		expect(table?.slice(1).map((row) => row.at(-1))).toEqual(amounts);
	});
});

it("parts regular quantities from bold amounts of one length", () => {
	const widthIn = (text: string) => (text.includes(",") ? VERDANA_BOLD : widthsIn({}, 0.636))(text);
	const quantities = ["25", "3", "19", "2"];
	const prices = ["495,00", "850,00", "310,00", "125,00"];
	const rows = prices.map((price, index): [string, number][] => {
		return [
			["Producto", 20],
			[quantities[index] ?? "", 100],
			[price, 106.5 + widthIn(price)],
		];
	});
	expect(textsOf(pageOf(rows, widthIn))?.map((row) => row.slice(1))).toEqual(
		prices.map((price, index) => [quantities[index], price]),
	);
});

it("arranges a page with text to the left of it", () => {
	const rows = ["12,50", "8,00", "310,00"].map((amount): [string, number][] => [
		["Pago", -80],
		["-20", -20],
		[amount, 90],
	]);
	expect(textsOf(pageOf(rows))).toEqual([
		["Pago", "-20", "12,50"],
		["Pago", "-20", "8,00"],
		["Pago", "-20", "310,00"],
	]);
});
