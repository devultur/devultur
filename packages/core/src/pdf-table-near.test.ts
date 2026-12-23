// Columns so close that only the rest of the page tells a number, a sign or an empty cell from what's beside it.
import { expect, it } from "vitest";
import { type PdfTextItem, type PdfTextPage, reconstructPdfTable } from "./documents";

/** Rows of 10-point text of the page itself. Numbers are given by where they end. */
function pageOf(rows: [text: string, x: number][][]): PdfTextPage {
	const widthOf = (text: string) => [...text].reduce((sum, letter) => sum + (/[ .,]/.test(letter) ? 2.8 : 5.6), 0);
	const lines = rows.map((cells, index) => ({
		...{ text: "", x: 0, y: 0, width: 0, height: 0 },
		items: cells.map(([text, x]): PdfTextItem => {
			const width = widthOf(text);
			const isText = /\p{L}|\//u.test(text);
			return { text, x: isText ? x : x - width, y: index * 14, width, height: 10, direction: "ltr" };
		}),
	}));
	return { number: 1, width: 600, height: 800, rotation: 0, requiresOcr: false, lines };
}
const textsOf = (page: PdfTextPage) =>
	reconstructPdfTable(page)?.rows.map((row) => row.map((cell) => cell?.text ?? null));

it("parts a quantity from a price with spaced thousands that nearly fills its column", () => {
	const prices = ["495 614,57", "1 850,00", "310 400,00", "12 500,00"];
	const rows = prices.map((price, index): [string, number][] => {
		return [
			["Producto", 20],
			[String(15 + index), 100],
			[price, 157.4],
			[`${index + 7} 434 218,55`, 250],
		];
	});
	expect(textsOf(pageOf(rows))).toEqual(
		prices.map((price, index) => ["Producto", String(15 + index), price, `${index + 7} 434 218,55`]),
	);
});

it("doesn't make balances negative for the dashes of an empty column that the opening balance lacks", () => {
	const movements = Array.from({ length: 9 }, (_, index): [string, number][] => {
		return [
			[`0${index + 1}/11`, 20],
			["Pago", 60],
			[`${index + 1}.600,00`, 150],
			[`- 16.65${index}.760,50`, 300],
		];
	});
	const table = textsOf(
		pageOf([
			[
				["01/11", 20],
				["Saldo", 60],
				["16.900.000,00", 300],
			],
			...movements,
		]),
	);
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
