import { expect, it } from "vitest";
import { type PdfTextItem, reconstructPdfTable } from "./documents";
import { linesOf } from "./pdf-lines";
import { placeWords } from "./pdf-ocr-words";

/** The same numbers on every run, both ends included. */
function random(seed: number) {
	let state = seed * 7919 + 1;
	return (low: number, high: number) => {
		state = (state * 48_271) % 2_147_483_647;
		return low + (state % (high - low + 1));
	};
}

// Endings that could be taken for a part of the amount after them.
const ENDINGS = [
	"mercado",
	"IVA",
	"PSE",
	"CUOTA A",
	"cuota 3 de 12",
	"CHEQUE 123",
	"factura 2025",
	"01/11",
	"No 4",
	"COP",
	"1234,56 USD",
	"2025.12",
];
/** About Helvetica's, or Courier's. */
function widthOf(letter: string): number {
	if (/[ .,/iljtfrI-]/.test(letter)) return 0.28;
	if (/[mMwW]/.test(letter)) return 0.83;
	return /\p{Lu}/u.test(letter) ? 0.69 : 0.56;
}
const widthsIn = (isMonospaced?: boolean) => (text: string) =>
	[...text].reduce((ems, letter) => ems + (isMonospaced ? 0.6 : widthOf(letter)), 0);

interface Options {
	source?: "ocr";
	thousands: string;
	/** Before the amount. */
	sign?: "-" | "- ";
	/** After the first amount of a row. */
	currency?: string;
	/** After some amounts. */
	ending?: " -";
	isMonospaced?: boolean;
	/** Without descriptions, or with a notice below in another font. */
	words?: "none" | "notice";
	/** An empty debit or credit is a dash, and balances are of one length. */
	hasDashes?: boolean;
}

/** Rows as PDF.js gives them, texts less than 0.6 ems apart as one, or as OCR does, word by word. */
function statement(
	seed: number,
	{ source, thousands, sign, currency = "", isMonospaced, words, hasDashes, ending }: Options,
) {
	const emsOf = widthsIn(isMonospaced);
	const next = random(seed);
	const em = next(6, 11);
	const date = seed % 2 === 0 ? "01/10/2026" : "01/11";
	const money = () => {
		const cents = next(100, next(0, 3) ? 99_999_999 : 99_999);
		const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+$)/g, thousands);
		return `${next(0, 4) === 0 ? (sign ?? "") : ""}${whole},${String(cents % 100).padStart(2, "0")}${ending && next(0, 2) === 0 ? ending : ""}`;
	};
	const longBalance = () => `${next(10, 29)}${thousands}${next(100, 999)}${thousands}${next(100, 999)},50`;
	const movements = Array.from({ length: next(6, 25) }, () => ({
		description: words === "none" ? "" : `Pago ${ENDINGS[next(0, ENDINGS.length - 1)]}`,
		amounts: [money() + currency, hasDashes ? longBalance() : money()],
		isCredit: next(0, 3) === 0,
	}));
	const widest = (texts: string[]) => Math.max(...texts.map(emsOf)) * em;
	// Monospaced columns are whole letters apart, and an empty cell's dash is farther from the next one than a space.
	const least = hasDashes ? 1 : 0;
	const gutter = () => em * (isMonospaced ? 0.6 * next(1 + least, 3) : next(16 + 4 * least, 60) / 40);
	const descriptionX = 20 + emsOf(`${date} `) * em + em;
	const amountWidth = widest(movements.map(({ amounts }) => amounts[0] ?? ""));
	const debitEnd = descriptionX + widest(movements.map((row) => row.description)) + gutter() + amountWidth;
	const creditEnd = debitEnd + gutter() + amountWidth;
	const balanceEnd = creditEnd + gutter() + widest(movements.map(({ amounts }) => amounts[1] ?? ""));
	const lines = movements.map(({ description, amounts, isCredit }, index) => {
		const itemAt = (text: string, x: number): PdfTextItem => {
			return { text, x, y: 20 + index * em * 1.5, width: emsOf(text) * em, height: em, direction: "ltr" };
		};
		const endingAt = (text: string, end: number) => itemAt(text, end - emsOf(text) * em);
		const [amount = "", balance = ""] = amounts;
		const [debit, credit] = isCredit ? [hasDashes ? "-" : "", amount] : [amount, hasDashes ? "-" : ""];
		const cells = [
			itemAt(date, 20),
			itemAt(description, descriptionX),
			endingAt(debit, debitEnd),
			endingAt(credit, creditEnd),
			endingAt(balance, balanceEnd),
		];
		const drawn = cells.filter(({ text }) => text);
		const items: PdfTextItem[] = [];
		for (const item of drawn) {
			if (source) {
				let { x } = item;
				for (const word of item.text.split(" ")) {
					// Around the ink, which is less than the letters take.
					const width = (emsOf(word) - 0.08) * em;
					items.push({ ...itemAt(word, x + 0.04 * em), width, height: 0.72 * em, source });
					x += emsOf(`${word} `) * em;
				}
				continue;
			}
			const last = items.at(-1);
			if (last && item.x - (last.x + last.width) < 0.6 * em) {
				last.text += ` ${item.text}`;
				last.width = item.x + item.width - last.x;
			} else items.push(item);
		}
		return { text: "", items, x: 0, y: 0, width: 0, height: 0 };
	});
	if (words === "notice") {
		const wordWidth = widthsIn();
		for (let index = 0; index < 8; index++) {
			let x = 20;
			const items = "Conserve este extracto como soporte de sus movimientos".split(" ").map((text): PdfTextItem => {
				const item = {
					...{ text, x, y: 1000 + index * em * 1.5, width: wordWidth(text) * em, height: 0.72 * em },
					source,
				};
				x += item.width + 0.28 * em;
				return { ...item, direction: "ltr" };
			});
			lines.push({ text: "", items, x: 0, y: 0, width: 0, height: 0 });
		}
	}
	return { date, movements, page: { number: 1, width: 5000, height: 5000, rotation: 0, requiresOcr: false, lines } };
}

it.each<Options>([
	{ thousands: "." },
	{ thousands: ".", sign: "-" },
	{ thousands: ".", sign: "- " },
	{ thousands: ".", currency: " USD" },
	{ thousands: " " },
	{ thousands: " ", sign: "-" },
	{ thousands: " ", isMonospaced: true },
	{ source: "ocr", thousands: ".", sign: "-" },
	{ source: "ocr", thousands: ".", sign: "- " },
	{ source: "ocr", thousands: ".", currency: " USD" },
	{ source: "ocr", thousands: " " },
	{ source: "ocr", thousands: " ", isMonospaced: true },
	{ source: "ocr", thousands: ".", sign: "- ", isMonospaced: true },
	{ source: "ocr", thousands: " ", sign: "- ", isMonospaced: true },
	{ source: "ocr", thousands: " ", isMonospaced: true, words: "none" },
	{ source: "ocr", thousands: " ", isMonospaced: true, words: "notice" },
	{ source: "ocr", thousands: ".", sign: "- ", isMonospaced: true, words: "none" },
	{ source: "ocr", thousands: ".", sign: "- ", isMonospaced: true, words: "notice" },
	{ thousands: ".", hasDashes: true },
	{ thousands: " ", hasDashes: true },
	{ source: "ocr", thousands: " ", hasDashes: true },
	{ thousands: ".", ending: " -" },
	{ thousands: " ", ending: " -" },
	{ thousands: ".", ending: " -", hasDashes: true },
	{ source: "ocr", thousands: ".", ending: " -" },
	{ source: "ocr", thousands: ".", ending: " -", isMonospaced: true },
	{ source: "ocr", thousands: ".", hasDashes: true },
	{ source: "ocr", thousands: ".", sign: "- ", hasDashes: true },
	{ source: "ocr", thousands: ".", isMonospaced: true, hasDashes: true },
	{ source: "ocr", thousands: " ", isMonospaced: true, hasDashes: true, words: "none" },
])("never gives an amount that isn't on the page, only whole texts it can't part: %o", (options) => {
	let [exact, total] = [0, 0];
	for (let seed = 1; seed <= 60; seed++) {
		const { date, movements, page } = statement(seed, options);
		const rows = reconstructPdfTable(page)?.rows ?? [];
		for (const [index, { amounts, description, isCredit }] of movements.entries()) {
			const texts = rows[index]?.flatMap((cell) => cell?.text ?? []) ?? [];
			const found = texts.filter((text) => /^[-\d][\d., ]*,\d\d(?: USD| -)?$/.test(text));
			// What a description says of another amount may have a cell of its own.
			const known = [...amounts, "1234,56", "1234,56 USD"];
			// When it isn't clear whose it is, a minus sign may be left beside its amount, where it can be seen.
			if (options.sign && texts.includes("-")) known.push(...amounts.map((amount) => amount.replace("- ", "")));
			const [first = "", balance = ""] = amounts;
			const cells = options.hasDashes ? (isCredit ? ["-", first, balance] : [first, "-", balance]) : amounts;
			const drawn = [date, description, ...cells].filter(Boolean).join(" ");
			expect(texts.join(" "), `seed ${seed}`).toBe(drawn);
			expect(known, `seed ${seed}: ${texts.join(" | ")}`).toEqual(expect.arrayContaining(found));
			total++;
			if (amounts.every((amount) => found.includes(amount))) exact++;
		}
	}
	expect(exact / total).toBeGreaterThan(0.9);
});

it("keeps whole an amount whose first space OCR lost", () => {
	const row = (index: number, texts: [string, number, number][]) => ({
		...{ text: "", x: 0, y: 0, width: 0, height: 0 },
		items: texts.map(([text, x, width]): PdfTextItem => {
			return { text, x, width, y: 20 + index * 14, height: 7.3, direction: "ltr", source: "ocr" };
		}),
	});
	const lines = [
		row(0, [
			["01/10", 40, 27],
			["Abono", 110, 33],
			["1147", 220, 24],
			["216,37", 248, 35],
		]),
		row(1, [
			["02/10", 40, 27],
			["Pago", 110, 25],
			["492,71", 248, 35],
		]),
		row(2, [
			["03/10", 40, 27],
			["Pago", 110, 25],
			["58", 233, 12],
			["492,71", 248, 35],
		]),
	];
	const table = reconstructPdfTable({ number: 1, width: 400, height: 300, rotation: 0, requiresOcr: false, lines });
	expect(table?.rows.map((cells) => cells.slice(2).map((cell) => cell?.text))).toEqual([
		["1147 216,37"],
		["492,71"],
		["58 492,71"],
	]);
});

it("puts together a number that OCR cut at a mark, even over the rest of it", () => {
	const lines = linesOf(
		placeWords(
			[1, 2, 3, 4].flatMap((row) => {
				const y = 20 + row * 14;
				const word = (text: string, x: number, width: number) => ({ text, x, y, width, height: 8 });
				const pieces = {
					2: [word("5.012.106,", 348, 71), word("43", 408, 12)],
					3: [word("5", 348, 5), word(".012.106,43", 356, 63)],
				}[row];
				const amount = pieces ?? [word("5.012.106,43", 348, 71)];
				return [word(`0${row}/10`, 40, 28), word("Pago", 120, 24), ...amount];
			}),
			1,
		),
	);
	const table = reconstructPdfTable({ number: 1, width: 500, height: 300, rotation: 0, requiresOcr: false, lines });
	expect(table?.rows.map((cells) => cells.at(-1)?.text.replace(" ", ""))).toEqual(Array(4).fill("5.012.106,43"));
});
