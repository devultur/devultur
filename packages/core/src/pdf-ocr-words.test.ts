import { expect, it } from "vitest";
import { linesOf } from "./pdf-lines";
import type { PdfOcrWord } from "./pdf-ocr";
import { placeWords } from "./pdf-ocr-words";

const WIDTH = 1000;
const HEIGHT = 700;
type Box = Pick<PdfOcrWord, "x" | "y" | "width" | "height">;

/** Three movements as an engine boxes them: around the ink, so each word has its own top and bottom. */
const movements = ["Compra", "Pago", "un"].flatMap((description, index): PdfOcrWord[] => {
	const top = 100 + index * 45;
	return [
		{ text: `0${index + 1}/11/2026`, x: 50, y: top, width: 150, height: 24 },
		{
			text: description,
			x: 260,
			y: description === "un" ? top + 6 : top,
			width: 100,
			height: description === "un" ? 18 : 30,
		},
		{ text: `${index + 1}.250,00`, x: 800, y: top + 1, width: 120, height: 28 },
	];
});
const texts = (words: PdfOcrWord[], scale = 2) => linesOf(placeWords(words, scale)).map((line) => line.text);
const EXPECTED = ["01/11/2026 Compra 1.250,00", "02/11/2026 Pago 2.250,00", "03/11/2026 un 3.250,00"];

it("puts words of one row on one line, whatever letters they have", () => {
	expect(texts(movements)).toEqual(EXPECTED);
	expect(texts([...movements].reverse())).toEqual(EXPECTED);
});

interface Sheet {
	degrees: number;
	/** Points between rows, of 8-point text. */
	pitch?: number;
	rowCount?: number;
	descriptions?: string[];
	/** An engine that gives a box per cell rather than per word. */
	isByCell?: boolean;
}

const LONG = ["Compra en papelería", "Pago", "Transferencia de nómina", "Abono"];

/** A statement as an engine would box it, some degrees off, at 240 dpi. */
function statement({ degrees, pitch = 12, rowCount = 45, descriptions = LONG, isByCell }: Sheet) {
	const scale = 240 / 72;
	const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
	const rows = Array.from({ length: rowCount }, (_, index) => {
		const description = descriptions[index % descriptions.length] ?? "";
		return {
			date: `${(index % 28) + 1}/11/2026`,
			description,
			amount: `${index + 1}.250,00`,
			isCredit: index % 3 === 0,
		};
	});
	const words = rows.flatMap(({ date, description, amount, isCredit }, index) => {
		const placed: [string, number][] = [[date, 45]];
		let x = 130;
		for (const text of isByCell ? [description] : description.split(" ")) {
			placed.push([text, x]);
			x += text.length * 4.4 + 2.4;
		}
		placed.push([amount, isCredit ? 500 : 380]);
		return placed.map(([text, left]): PdfOcrWord => {
			const width = text.length * 4.4;
			const top = 60 + index * pitch - (/[\p{Lu}\d/bdfhklt]/u.test(text) ? 5.8 : 4.3);
			const bottom = 60 + index * pitch + (/[gjpqy,]/.test(text) ? 1.6 : 0);
			// The box around the turned one.
			const corners = [left, left + width].flatMap((cx) =>
				[top, bottom].map((cy) => [cx * cos - cy * sin, cx * sin + cy * cos]),
			);
			const xs = corners.map(([cx = 0]) => cx + 60);
			const ys = corners.map(([, cy = 0]) => cy + 60);
			const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
			return {
				text,
				x: x0 * scale,
				y: y0 * scale,
				width: (Math.max(...xs) - x0) * scale,
				height: (Math.max(...ys) - y0) * scale,
			};
		});
	});
	const expected = rows.map(({ date, description, amount }) => `${date} ${description} ${amount}`);
	return { words, expected, scale };
}

const ONE_WORD = ["Compra", "Pago", "Abono", "Retiro"];

it.each([
	0, 0.4, 0.7, 1, 1.5, 2, 3, -0.4, -0.7, -1, -1.5, -2, -3,
])("keeps amounts on their row on a page %d° off", (degrees) => {
	for (const sheet of [{}, { isByCell: true }, { descriptions: ONE_WORD, pitch: 13, rowCount: 28 }, { rowCount: 8 }]) {
		const { words, expected, scale } = statement({ degrees, ...sheet });
		expect(texts(words, scale), JSON.stringify(sheet)).toEqual(expected);
	}
});

it("never puts an amount on another row, though it may leave it alone, with very few", () => {
	for (const degrees of [-3, -2, -1, 0, 1, 2, 3]) {
		for (const rowCount of [1, 2, 3, 4, 5]) {
			const { words, expected, scale } = statement({ degrees, rowCount, descriptions: ONE_WORD });
			const lines = texts(words, scale);
			for (const line of lines)
				expect(
					expected.some((row) => row.includes(line)),
					`${degrees}° ${line}`,
				).toBe(true);
			if (degrees === 0) expect(lines).toEqual(expected);
		}
	}
});

it("follows a few rows askew", () => {
	for (const slope of [0.03, -0.03]) {
		expect(texts(movements.map((word) => ({ ...word, y: word.y + word.x * slope })))).toEqual(EXPECTED);
	}
});

it("leaves an amount on its own when two rows could have it", () => {
	const between = [
		{ text: "Uno", x: 50, y: 100, width: 60, height: 30 },
		{ text: "Dos", x: 50, y: 136, width: 60, height: 30 },
		{ text: "9,50", x: 700, y: 118, width: 60, height: 30 },
	];
	expect(texts(between).sort()).toEqual(["9,50", "Dos", "Uno"]);
});

it("places as many words as an extraction may have without holding the thread", () => {
	const words = Array.from({ length: 100_000 }, (_, index): PdfOcrWord => {
		return { text: "palabra", x: (index % 20) * 80, y: Math.floor(index / 20) * 30, width: 70, height: 20 };
	});
	const start = performance.now();
	expect(placeWords(words, 1)).toHaveLength(100_000);
	expect(performance.now() - start).toBeLessThan(3000);
});

/** The box on the page as it was scanned, which has to be turned clockwise by `rotation` to read it. */
const turnedBack = ({ x, y, width, height }: Box, rotation: number): Box => {
	if (rotation === 90) return { x: y, y: WIDTH - x - width, width: height, height: width };
	if (rotation === 180) return { x: WIDTH - x - width, y: HEIGHT - y - height, width, height };
	if (rotation === 270) return { x: HEIGHT - y - height, y: x, width: height, height: width };
	return { x, y, width, height };
};

it.each([90, 180, 270] as const)("reads a page scanned %i° off, from its first row", (rotation) => {
	const turned = movements.map((word) => ({ ...word, ...turnedBack(word, rotation), rotation }));
	expect(texts(turned)).toEqual(EXPECTED);
	const [first] = placeWords(turned, 2);
	const { x, y, width, height } = turned[0] as PdfOcrWord;
	expect(first?.item).toMatchObject({ x: x / 2, y: y / 2, width: width / 2, height: height / 2 });
});
