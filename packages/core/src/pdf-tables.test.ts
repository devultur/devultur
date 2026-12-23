import { describe, expect, it } from "vitest";
import { extractPdfText, type PdfTextItem, reconstructPdfTable } from "./documents";
import { linesOf } from "./pdf-lines";
import type { PdfOcrWord } from "./pdf-ocr";
import { placeWords } from "./pdf-ocr-words";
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

/** The same from words with their boxes, as OCR gives them: 8 points high and 5 wide per letter. */
function wordsPage(rows: [text: string, x: number][][]) {
	const lines = rows.map((row, index) => {
		const items = row.map(([text, x]): PdfTextItem => {
			return { text, x, y: 20 + index * 15, width: text.length * 5, height: 8, direction: "ltr" };
		});
		return { text: "", items, x: 0, y: 0, width: 0, height: 0 };
	});
	return { number: 1, width: 400, height: 300, rotation: 0, requiresOcr: false, lines };
}

/** In points, at the size of `pageOf`. */
const drawnWidthOf = async (text: string) => (await pageOf([[[text, 0]]])).lines[0]?.items[0]?.width ?? 0;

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

	it("parts the amounts of a row that nearly touch in columns few rows use", async () => {
		for (const gutter of [1.5, 3, 4, 5, 7]) {
			const debit = (day: number): [string, number][] => [
				[`${day}/11`, 20],
				["Pago", 60],
				["1.234,50", 150],
			];
			const page = await pageOf([
				...[1, 2, 3, 4, 5, 6].map(debit),
				[
					["7/11", 20],
					["Abono", 60],
					["234.561,89", 220],
					["934.561,89", 220 + 40.1 + gutter],
				],
			]);
			expect(textsOf(reconstructPdfTable(page))?.at(-1), `${gutter} points`).toEqual([
				"7/11",
				"Abono",
				null,
				"234.561,89",
				"934.561,89",
			]);
		}
	});

	it("keeps a number's pieces together: its sign, its currency and its thousands", () => {
		const row = (day: number, ...amount: [string, number][]): [string, number][] => [
			[`0${day}/11`, 20],
			["Pago", 80],
			...amount,
		];
		const amounts = [
			row(1, ["250,00", 230]),
			row(2, ["-", 190], ["1.250.000,00", 197]),
			row(3, ["$", 190], ["1.250.000,00", 197]),
			row(4, ["450,00", 230], ["CR", 263]),
		];
		expect(textsOf(reconstructPdfTable(wordsPage(amounts)))?.map((cells) => cells.slice(2))).toEqual([
			["250,00"],
			["- 1.250.000,00"],
			["$ 1.250.000,00"],
			["450,00 CR"],
		]);
		const spaced = [row(1, ["250,00", 230]), row(2, ["12", 215], ["345,67", 229]), row(3, ["99,00", 235])];
		expect(textsOf(reconstructPdfTable(wordsPage(spaced)))?.[1]).toEqual(["02/11", "Pago", "12 345,67"]);
	});

	/** Statement rows, and one whose texts are drawn one after the other, `gap` ems apart. */
	async function rowDrawn(texts: string[], gap: number, usual = "1.250,00") {
		const widths = await Promise.all(texts.map(drawnWidthOf));
		let end = 60 - gap * 8;
		const row = texts.map((text, index): [string, number] => {
			const x = end + gap * 8;
			end = x + (widths[index] ?? 0);
			return [text, x];
		});
		// Its last amount lines up with the others.
		const usualX = end - (await drawnWidthOf(usual));
		const rows = [1, 2, 3, 4, 5, 6].map((day): [string, number][] => [
			[`${day}/11`, 20],
			["Pago", 60],
			[usual, Math.max(usualX, 100)],
		]);
		const page = await pageOf([...rows, [["7/11", 20], ...row]]);
		return textsOf(reconstructPdfTable(page))?.at(-1)?.slice(1);
	}

	it("parts an amount from any description that reaches it", async () => {
		for (const gap of [0.2, 0.4, 0.55]) {
			for (const ending of [
				"COMISION DE MANEJO MAS IVA",
				"PAGO POR PSE",
				"CUOTA A",
				"Pago cuota 3 de 12",
				"CHEQUE 123",
			]) {
				expect(await rowDrawn([ending, "456,78"], gap), `${ending}, ${gap}`).toEqual([ending, "456,78"]);
			}
		}
	});

	it("leaves whole what could be read in two ways", async () => {
		// Nothing on this page says that thousands aren't apart.
		expect(await rowDrawn(["Pago cuota 3 de 12", "500,00"], 0.4, "250,00")).toEqual([
			"Pago cuota 3 de 12 500,00",
			null,
		]);
		expect((await rowDrawn(["1.250,00", "-", "9.000,00"], 0.3))?.filter(Boolean)).toEqual(["1.250,00 - 9.000,00"]);
		expect(await rowDrawn(["Pago factura", "1250"], 0.4)).toEqual(["Pago factura 1250", null]);
	});

	it("gives a dash to the amount it's nearer to", () => {
		const row = (dash: number): [string, number][] => [
			["01/11", 20],
			["1.250,00", 100],
			["-", dash],
			["3.000,00", 155],
		];
		const rows = (dash: number) =>
			[row(400), row(400), row(400), row(dash)].map((cells) => cells.filter(([, x]) => x < 400));
		// The first ends at 140.
		expect(textsOf(reconstructPdfTable(wordsPage(rows(147))))?.at(-1)).toEqual(["01/11", "1.250,00", "- 3.000,00"]);
		expect(textsOf(reconstructPdfTable(wordsPage(rows(142))))?.at(-1)).toEqual(["01/11", "1.250,00 -", "3.000,00"]);
	});

	it("keeps spaced thousands whole after a description that nearly touches them", () => {
		const usual = (day: number): [string, number][] => [
			[`0${day}/11`, 20],
			["Pago", 60],
			["1", 250],
			["250", 257.5],
			["000,00", 275],
		];
		const last: [string, number][] = [
			["04/11", 20],
			["Pago recibido de la cuenta de ahorros", 61],
			...usual(4).slice(2),
		];
		const table = reconstructPdfTable(wordsPage([...[1, 2, 3].map(usual), last]));
		expect(textsOf(table)?.at(-1)).toEqual(["04/11", "Pago recibido de la cuenta de ahorros", "1 250 000,00"]);
		const nearer = [...last.slice(0, 1), ["Pago recibido de la cuenta de ahorros", 63.5], ...last.slice(2)] as [
			string,
			number,
		][];
		expect(textsOf(reconstructPdfTable(wordsPage([...[1, 2, 3].map(usual), nearer])))?.at(-1)).toEqual([
			"04/11",
			"Pago recibido de la cuenta de ahorros 1 250 000,00",
			null,
		]);
	});

	it("doesn't take long over long texts of numbers", () => {
		const long = Array.from({ length: 200_000 }, () => "123").join(" ");
		const many = Array.from({ length: 20_000 }, (_, index): [string, number] => ["123", index * 15.5]);
		const page = wordsPage([
			[
				["1", 10],
				[long, 40],
			],
			[
				["1", 10],
				["2", 100],
			],
			many,
		]);
		const start = performance.now();
		expect(() => reconstructPdfTable({ ...page, width: 1e7 })).toThrow("Table too large");
		expect(performance.now() - start).toBeLessThan(3000);
	});

	it("parts long numbers without separators, and leaves a date in one cell", () => {
		const rows = [1, 2, 3].map((): [string, number][] => [
			["12", 20],
			["11", 32],
			["2026", 44],
			["1250", 120],
			["98000", 144],
		]);
		expect(textsOf(reconstructPdfTable(wordsPage(rows)))?.[0]).toEqual(["12 11 2026", "1250", "98000"]);
	});

	it("doesn't let known columns join two amounts or cut a description", () => {
		const page = wordsPage([
			[
				["01/11", 20],
				["Transferencia", 60],
				["de", 128],
				["Maria", 141],
				["Gomez", 169],
				["Restrepo", 197],
				["50,00", 260],
			],
			[
				["02/11", 20],
				["Pago", 60],
				["10,00", 230.5],
				["99,00", 262],
			],
		]);
		const table = reconstructPdfTable(page, { dividers: [50, 210, 255] });
		expect(textsOf(table)).toEqual([
			["01/11", "Transferencia de Maria Gomez Restrepo", null, "50,00"],
			["02/11", "Pago", "10,00", "99,00"],
		]);
	});

	it("parts a description from the amount after it when the PDF has them as one text", async () => {
		const row = (day: number, text: string, amount: string): [string, number][] => [
			[`${day}/11`, 20],
			[`${text} ${amount}`, 60],
			["9.000,00", 260],
		];
		const page = await pageOf([
			...[1, 2, 3, 4, 5, 6].map((day): [string, number][] => [
				[`${day}/11`, 20],
				["Pago", 60],
				["1.250,00", 200],
				["9.000,00", 260],
			]),
			row(7, "Transferencia a otra cuenta de ahorros", "$ 12 345,67"),
			row(8, "Pago de la factura 1.250,00 de noviembre", "USD"),
		]);
		const table = reconstructPdfTable(page);
		expect(textsOf(table)?.slice(6)).toEqual([
			["7/11", "Transferencia a otra cuenta de ahorros", "$ 12 345,67", "9.000,00"],
			["8/11", "Pago de la factura 1.250,00 de noviembre USD", null, "9.000,00"],
		]);
		const [text, amount] = [table?.rows[6]?.[1]?.items[0], table?.rows[6]?.[2]?.items[0]];
		expect((text?.x ?? 0) + (text?.width ?? 0)).toBeLessThan(amount?.x ?? 0);
	});

	it("tells close headers apart, and leaves whole one that a limit falls inside of", () => {
		const rows = (x: number) =>
			[1, 2, 3, 4].map((row): [string, number][] => [
				[`${row}`, 40],
				[`${row}.250`, x],
			]);
		const headers: [string, number][] = [
			["Cant.", 20],
			["Valor", 48],
		];
		expect(textsOf(reconstructPdfTable(wordsPage([headers, ...rows(48)])))?.[0]).toEqual(["Cant.", "Valor"]);
		const wide = wordsPage([[...headers, ["unitario", 75]], ...rows(90)]);
		expect(textsOf(reconstructPdfTable(wide))?.[0]).toEqual(["Cant. Valor unitario", null]);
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
	const gutter = (height * next(3, 39)) / 10;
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
		const isMixed = new Set(movements.map(({ isCredit }) => isCredit)).size > 1;
		const rows = textsOf(reconstructPdfTable(page)) ?? [];
		const amounts = movements.map(({ amount, isCredit }) =>
			isMixed ? (isCredit ? [null, amount] : [amount, null]) : [amount],
		);
		expect(
			rows.map((row) => row.slice(isMixed ? -2 : -1)),
			`seed ${seed}`,
		).toEqual(amounts);
		// Dates and descriptions this close to each other may share a cell.
		const words = movements.map(({ date, description }) => `${date} ${description}`);
		expect(
			rows.map((row) =>
				row
					.slice(0, isMixed ? -2 : -1)
					.filter(Boolean)
					.join(" "),
			),
			`seed ${seed}`,
		).toEqual(words);
	}
});

it("leaves the page's own table where it is when a scan beside it is askew", () => {
	const row = (index: number, isCredit: boolean): PdfTextItem[] => {
		const amount = `${index + 1}.250,00`;
		const texts: [string, number][] = [
			["01/11", 60],
			["Pago", 155],
			[amount, (isCredit ? 274 : 234) - amount.length * 4],
		];
		return texts.map(([text, x]) => {
			return { text, x, y: 60 + index * 12, width: text.length * 4, height: 7, direction: "ltr" };
		});
	};
	const credits = Array.from({ length: 30 }, (_, index) => index % 3 === 1);
	for (const degrees of [-4, 4]) {
		const slope = Math.tan((degrees * Math.PI) / 180);
		const scan = Array.from({ length: 160 }, (_, index): PdfTextItem => {
			const [x, y] = [60 + (index % 4) * 110, 480 + Math.floor(index / 4) * 9];
			return {
				text: "texto",
				x: x - slope * y,
				y: y + slope * x,
				width: 25,
				height: 8,
				direction: "ltr",
				source: "ocr",
			};
		});
		const lines = [...credits.map((isCredit, index) => row(index, isCredit)), ...scan.map((item) => [item])];
		const page = {
			...{ number: 1, width: 595, height: 842, rotation: 0, requiresOcr: false },
			lines: lines.map((items) => ({ text: "", items, x: 0, y: 0, width: 0, height: 0 })),
		};
		const table = reconstructPdfTable(page, { dividers: [100, 200, 237] });
		expect(
			textsOf(table)
				?.slice(0, 30)
				.map((cells) => cells[3] !== null),
		).toEqual(credits);
	}
});

it("keeps the columns of a page scanned askew, with the boxes where they are on it", () => {
	const right = (text: string, edge: number): [string, number] => [text, edge - text.length * 4.4];
	for (const degrees of [-3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3]) {
		const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
		const movements = Array.from({ length: 50 }, (_, index) => ({
			amount: `${index + 1}.250,00`,
			isCredit: index % 4 === 1,
		}));
		const words = movements.flatMap(({ amount, isCredit }, index) => {
			const y = 60 + index * 14;
			const placed = [
				["01/11/2026", 60],
				[["Compra", "Pago", "Abono"][index % 3] ?? "", 150],
			] as [string, number][];
			return [...placed, right(amount, isCredit ? 430 : 360)].map(([text, x]): PdfOcrWord => {
				const width = text.length * 4.4;
				const corners = [x, x + width].flatMap((cx) =>
					[y - 6, y].map((cy) => [cx * cos - cy * sin, cx * sin + cy * cos]),
				);
				const [xs, ys] = [corners.map(([cx = 0]) => cx + 60), corners.map(([, cy = 0]) => cy + 60)];
				const [left, top] = [Math.min(...xs), Math.min(...ys)];
				return { text, x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
			});
		});
		const lines = linesOf(placeWords(words, 1));
		const table = reconstructPdfTable({ number: 1, width: 700, height: 900, rotation: 0, requiresOcr: false, lines });
		const amounts = movements.map(({ amount, isCredit }) => (isCredit ? [null, amount] : [amount, null]));
		expect(
			textsOf(table)?.map((row) => row.slice(2)),
			`${degrees}°`,
		).toEqual(amounts);
		expect(table?.rows[0]?.[0]?.x).toBeCloseTo(words[0]?.x ?? 0);
	}
});
