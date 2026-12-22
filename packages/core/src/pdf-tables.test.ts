import { describe, expect, it } from "vitest";
import { extractPdfText, type PdfTextItem, reconstructPdfTable } from "./documents";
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

	it("keeps long descriptions whole, and their amounts apart, where most are short", async () => {
		const row = (day: number, text: string, amount: string, x = 300): [string, number][] => [
			[`${day}/11`, 20],
			[text, 60],
			[amount, x],
		];
		const page = await pageOf([
			row(1, "Pago", "10,00"),
			row(2, "Pago", "20,00"),
			row(3, "Pago", "30,00"),
			row(4, "Transferencia recibida de Maria Fernanda Gomez Restrepo", "40,00"),
			row(5, "Transferencia recibida de Maria Fernanda Gomez Perez", "50,00", 360),
		]);
		expect(textsOf(reconstructPdfTable(page))?.slice(2)).toEqual([
			["3/11", "Pago", "30,00", null],
			["4/11", "Transferencia recibida de Maria Fernanda Gomez Restrepo", "40,00", null],
			["5/11", "Transferencia recibida de Maria Fernanda Gomez Perez", null, "50,00"],
		]);
	});

	it("parts amounts that nearly touch, and debits from credits with a narrow gutter", async () => {
		// 8-point Helvetica: these amounts are 47 points wide, so 9 are left between them.
		const both = await pageOf(
			[1, 2, 3].map((day) => [
				[`${day}/11`, 20],
				["1.234.561,89", 100],
				["9.234.561,89", 154],
			]),
		);
		expect(textsOf(reconstructPdfTable(both))?.[1]).toEqual(["2/11", "1.234.561,89", "9.234.561,89"]);
		const either = await pageOf(
			[1, 2, 3, 4, 5].map((day) => [
				[`${day}/11`, 20],
				["1.234.561,89", day % 2 ? 100 : 154],
			]),
		);
		expect(textsOf(reconstructPdfTable(either))?.slice(0, 2)).toEqual([
			["1/11", "1.234.561,89", null],
			["2/11", null, "1.234.561,89"],
		]);
	});

	it("isn't joined by two headers close together", async () => {
		const page = await pageOf([
			[
				["Fecha", 20],
				["Valor debitos", 100],
				["Valor creditos", 154],
			],
			...[1, 2, 3, 4, 5].map((day): [string, number][] => [
				[`${day}/11`, 20],
				["1.234.561,89", day % 2 ? 100 : 154],
			]),
		]);
		const rows = textsOf(reconstructPdfTable(page));
		expect(rows?.[1]).toEqual(["1/11", "1.234.561,89", null]);
		expect(rows?.[2]).toEqual(["2/11", null, "1.234.561,89"]);
	});

	it("reads a cell as its line does: a footnote's number isn't part of the amount", async () => {
		const content = [1, 2, 3]
			.map((row) => `${textAt("Fee", 20, 280 - row * 20)} ${textAt("123.45", 200, 280 - row * 20)}`)
			.concat(textAt("1", 236.8, 265, 6))
			.join("\n");
		const [page] = (await extractPdfText(syntheticPdf({ content }))).pages;
		expect(page?.lines[0]?.text).toBe("Fee 123.45 1");
		expect(page && textsOf(reconstructPdfTable(page))?.[0]).toEqual(["Fee", "123.45 1"]);
	});

	it("parts whole pesos, and doesn't part a reference inside a description", async () => {
		const page = await pageOf(
			[1, 2, 3, 4].map((day) => [
				[`${day}/11`, 20],
				[`Cuota ${day} de 12`, 60],
				[`$ ${day}50.000`, 180],
				[`$ 1.${day}50.000`, 260],
			]),
		);
		expect(textsOf(reconstructPdfTable(page))?.[2]).toEqual(["3/11", "Cuota 3 de 12", "$ 350.000", "$ 1.350.000"]);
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

/** The same numbers on every run. */
function random(seed: number) {
	let state = seed + 1;
	return (from: number, to: number) => {
		state = (state * 48_271) % 2_147_483_647;
		return from + (state % (to - from + 1));
	};
}

const DESCRIPTION = ["Pago", "Compra", "Transferencia", "recibida", "de", "nómina", "Cuota", "3", "12", "María"];

/** A statement with columns as wide as they need, `gutter` apart, and amounts lined up on the right. */
function randomStatement(seed: number) {
	const next = random(seed);
	const height = next(6, 11);
	const widthOf = (text: string) => (text.length * height) / 2;
	const gutter = (height * next(9, 39)) / 10;
	const creditShare = [5, 20, 50][next(0, 2)] ?? 0;
	const longest = next(1, 6);
	const isWhole = next(0, 2) === 0;
	const money = () => {
		const cents = next(100_000, 99_999_999);
		return (isWhole ? cents : cents / 100).toLocaleString("de-DE", { minimumFractionDigits: isWhole ? 0 : 2 });
	};
	const movements = Array.from({ length: next(4, 40) }, (_, index) => ({
		date: `${String((index % 28) + 1).padStart(2, "0")}/11`,
		description: Array.from({ length: next(1, longest) }, () => DESCRIPTION[next(0, 9)]).join(" "),
		amount: money(),
		isCredit: next(1, 100) <= creditShare,
	}));
	const descriptionX = 20 + widthOf("01/11") + gutter;
	const widest = (texts: string[]) => Math.max(...texts.map(widthOf));
	const amountWidth = widest(movements.map(({ amount }) => amount));
	const debitRight = descriptionX + widest(movements.map(({ description }) => description)) + gutter + amountWidth;
	const creditRight = debitRight + gutter + amountWidth;
	const lines = movements.map(({ date, description, amount, isCredit }, index) => {
		const itemsAt = (text: string, x: number): PdfTextItem => {
			return { text, x, y: 20 + index * height * 1.5, width: widthOf(text), height, direction: "ltr" };
		};
		let x = descriptionX;
		const words = description.split(" ").map((text) => {
			const item = itemsAt(text, x);
			x += item.width + height * 0.3;
			return item;
		});
		const amountX = (isCredit ? creditRight : debitRight) - widthOf(amount);
		const items = [itemsAt(date, 20), ...words, itemsAt(amount, amountX)];
		return { text: "", items, x: 0, y: 0, width: 0, height: 0 };
	});
	return { movements, page: { number: 1, width: 5000, height: 5000, rotation: 0, requiresOcr: false, lines } };
}

it("never puts an amount in the wrong column, whatever the widths and gutters", () => {
	for (let seed = 0; seed < 500; seed++) {
		const { movements, page } = randomStatement(seed);
		const columns = new Set(movements.map(({ isCredit }) => isCredit)).size;
		const hasCredits = movements.some(({ isCredit }) => isCredit);
		const expected = movements.map(({ date, description, amount, isCredit }) => {
			const amounts = columns === 1 ? [amount] : isCredit ? [null, amount] : [amount, null];
			return [date, description, ...amounts];
		});
		expect(textsOf(reconstructPdfTable(page)), `seed ${seed}, credits: ${hasCredits}`).toEqual(expected);
	}
});
