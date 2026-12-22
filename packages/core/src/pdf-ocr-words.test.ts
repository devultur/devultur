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

it("follows the rows of a page scanned askew", () => {
	for (const slope of [0.03, -0.03]) {
		expect(texts(movements.map((word) => ({ ...word, y: word.y + word.x * slope })))).toEqual(EXPECTED);
	}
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
