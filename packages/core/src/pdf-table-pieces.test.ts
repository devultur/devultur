import { expect, it } from "vitest";
import { type PdfTextItem, reconstructPdfTable } from "./documents";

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
];
const emsOf = (text: string) =>
	[...text].reduce((ems, letter) => ems + (/[\p{L}\p{Nd}]/u.test(letter) ? 0.56 : 0.28), 0);

interface Options {
	source?: "ocr";
	thousands: string;
	hasSigns: boolean;
}

/** Rows as PDF.js gives them, texts less than 0.6 ems apart as one, or as OCR does, word by word. */
function statement(seed: number, { source, thousands, hasSigns }: Options) {
	const next = random(seed);
	const em = next(6, 11);
	const money = () => {
		const cents = next(100, next(0, 3) ? 99_999_999 : 99_999);
		const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+$)/g, thousands);
		return `${hasSigns && next(0, 4) === 0 ? "-" : ""}${whole},${String(cents % 100).padStart(2, "0")}`;
	};
	const movements = Array.from({ length: next(6, 25) }, () => ({
		description: `Pago ${ENDINGS[next(0, ENDINGS.length - 1)]}`,
		amounts: [money(), money()],
		isCredit: next(0, 3) === 0,
	}));
	const widest = (texts: string[]) => Math.max(...texts.map(emsOf)) * em;
	const gutter = () => (em * next(16, 60)) / 40;
	const descriptionX = 20 + emsOf("01/11 ") * em + em;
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
		const amountEnd = isCredit ? creditEnd : debitEnd;
		const drawn = [
			itemAt("01/11", 20),
			itemAt(description, descriptionX),
			endingAt(amount, amountEnd),
			endingAt(balance, balanceEnd),
		];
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
	return { movements, page: { number: 1, width: 5000, height: 5000, rotation: 0, requiresOcr: false, lines } };
}

it.each<Options>([
	{ thousands: ".", hasSigns: false },
	{ thousands: ".", hasSigns: true },
	{ thousands: " ", hasSigns: false },
	{ thousands: " ", hasSigns: true },
	{ source: "ocr", thousands: ".", hasSigns: true },
	{ source: "ocr", thousands: " ", hasSigns: false },
])("never gives an amount that isn't on the page, only whole texts it can't part: %o", (options) => {
	let [exact, total] = [0, 0];
	for (let seed = 1; seed <= 60; seed++) {
		const { movements, page } = statement(seed, options);
		const rows = reconstructPdfTable(page)?.rows ?? [];
		for (const [index, { amounts, description }] of movements.entries()) {
			const texts = rows[index]?.flatMap((cell) => cell?.text ?? []) ?? [];
			const found = texts.filter((text) => /^[-\d][\d., ]*,\d\d$/.test(text));
			const drawn = `01/11 ${description} ${amounts.join(" ")}`;
			expect(texts.join(" "), `seed ${seed}`).toBe(drawn);
			expect(amounts, `seed ${seed}: ${texts.join(" | ")}`).toEqual(expect.arrayContaining(found));
			total++;
			if (found.length === 2) exact++;
		}
	}
	expect(exact / total).toBeGreaterThan(0.97);
});
