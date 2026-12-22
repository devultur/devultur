import { describe, expect, it } from "vitest";
import { extractPdfText, reconstructPdfTable } from "./documents";
import { syntheticPdf, textAt } from "./synthetic-pdf";

/** A page with each row's texts at their x, 15 points apart from the top. */
async function pageOf(rows: [text: string, x: number][][]) {
	const content = rows.flatMap((row, index) => row.map(([text, x]) => textAt(text, x, 280 - index * 15, 8))).join("\n");
	const [page] = (await extractPdfText(syntheticPdf({ content }))).pages;
	if (!page) throw new Error("No page");
	return page;
}
const textsOf = (table: ReturnType<typeof reconstructPdfTable>) =>
	table?.rows.map((row) => row.map((cell) => cell?.text ?? null));

describe("reconstructPdfTable", () => {
	it("finds the columns, and leaves null what a row doesn't have", async () => {
		const page = await pageOf([
			[
				["A", 20],
				["Blue", 110],
				["15", 300],
			],
			[
				["B", 20],
				["30", 300],
			],
			[
				["C", 20],
				["Red one", 110],
				["66", 300],
			],
		]);
		const table = reconstructPdfTable(page);
		expect(textsOf(table)).toEqual([
			["A", "Blue", "15"],
			["B", null, "30"],
			["C", "Red one", "66"],
		]);
		expect(table?.rows[0]?.[2]).toMatchObject({ x: 300, items: [{ text: "15" }] });
		expect(table?.page).toBe(1);
	});

	it("keeps a column few rows use apart from its neighbors: a credit isn't a debit", async () => {
		const debit = (day: number): [string, number][] => [
			[`${day}/11`, 20],
			["Purchase", 80],
			["10.00", 200],
			["90.00", 340],
		];
		const page = await pageOf([
			...[1, 2, 3, 4, 5, 6].map(debit),
			[
				["7/11", 20],
				["Deposit", 80],
				["500.00", 270],
				["590.00", 340],
			],
		]);
		expect(textsOf(reconstructPdfTable(page))?.at(-1)).toEqual(["7/11", "Deposit", null, "500.00", "590.00"]);
		expect(textsOf(reconstructPdfTable(page))?.[0]).toEqual(["1/11", "Purchase", "10.00", null, "90.00"]);
	});

	it("tells debits from credits when no row has both, nor a balance after them", async () => {
		const movement = (day: number, amount: string, x: number): [string, number][] => [
			[`${day}/11`, 20],
			["Payment", 80],
			[amount, x],
		];
		const page = await pageOf([
			movement(1, "10.00", 220),
			movement(2, "7.00", 225),
			movement(3, "500.00", 340),
			movement(4, "12.00", 220),
		]);
		expect(textsOf(reconstructPdfTable(page))).toEqual([
			["1/11", "Payment", "10.00", null],
			["2/11", "Payment", "7.00", null],
			["3/11", "Payment", null, "500.00"],
			["4/11", "Payment", "12.00", null],
		]);
	});

	it("isn't confused by a long total, a title or a description that goes on below", async () => {
		const movement = (day: number): [string, number][][] => [
			[
				[`${day}/11`, 20],
				["Transfer to", 80],
				["10.00", 340],
			],
			[["a third party", 80]],
		];
		const page = await pageOf([
			[["Statement of an account nobody has", 20]],
			...[1, 2, 3, 4].flatMap(movement),
			[
				["Total of all the movements of the month", 20],
				["40.00", 340],
			],
		]);
		const rows = textsOf(reconstructPdfTable(page));
		expect(rows?.[1]).toEqual(["1/11", "Transfer to", "10.00"]);
		expect(rows?.[2]).toEqual([null, "a third party", null]);
		expect(rows?.at(-1)?.at(-1)).toBe("40.00");
	});

	it("takes a region and known columns", async () => {
		const page = await pageOf([
			[
				["Title", 20],
				["Page 1", 340],
			],
			[
				["A", 20],
				["1", 200],
			],
			[
				["B", 20],
				["2", 200],
			],
		]);
		const region = { x: 0, y: 20, width: 400, height: 280 };
		expect(textsOf(reconstructPdfTable(page, { region }))).toEqual([
			["A", "1"],
			["B", "2"],
		]);
		expect(textsOf(reconstructPdfTable(page, { region, dividers: [100, 300] }))).toEqual([
			["A", "1", null],
			["B", "2", null],
		]);
		for (const dividers of [[300, 100], [0], [400], [Number.NaN]]) {
			expect(() => reconstructPdfTable(page, { dividers })).toThrow(RangeError);
		}
	});

	it("gives null for prose and for an empty page", async () => {
		expect(reconstructPdfTable(await pageOf([[["Just a line", 20]], [["and another", 20]]]))).toBeNull();
		expect(reconstructPdfTable(await pageOf([]))).toBeNull();
	});
});
