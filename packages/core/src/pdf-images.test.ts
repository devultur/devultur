import { OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import { extractPdfText } from "./documents";
import { imageBoxes } from "./pdf-images";
import { syntheticPdf, textAt } from "./synthetic-pdf";

const boxes = (...operators: [number, unknown][]) =>
	imageBoxes(
		{ fnArray: operators.map(([operator]) => operator), argsArray: operators.map(([, args]) => args) },
		OPS,
		[1, 0, 0, -1, 0, 800],
	);

it("places an image through the transforms and forms it's drawn in", () => {
	expect(
		boxes(
			[OPS.save, null],
			[OPS.paintFormXObjectBegin, [[2, 0, 0, 2, 10, 0], null]],
			[OPS.transform, [100, 0, 0, 50, 20, 300]],
			[OPS.paintImageXObject, ["img", 1, 1]],
			[OPS.paintFormXObjectEnd, null],
			[OPS.transform, [0, 30, -40, 0, 100, 100]],
			[OPS.paintImageMaskXObject, [{}]],
			[OPS.restore, null],
			[OPS.paintInlineImageXObject, [{}]],
		),
	).toEqual([
		{ x: 50, y: 100, width: 200, height: 100 },
		{ x: 60, y: 670, width: 40, height: 30 },
		{ x: 0, y: 799, width: 1, height: 1 },
	]);
});

it("places each of the images PDF.js joins in one operator", () => {
	const transform = [10, 0, 0, 20, 5, 0];
	const expected = [{ x: 5, y: 780, width: 10, height: 20 }];
	expect(boxes([OPS.paintImageXObjectRepeat, ["img", 10, 20, [5, 0]]])).toEqual(expected);
	expect(boxes([OPS.paintImageMaskXObjectRepeat, [{}, 10, 0, 0, 20, [5, 0, 5, 20]]])).toEqual([
		...expected,
		{ x: 5, y: 760, width: 10, height: 20 },
	]);
	expect(boxes([OPS.paintInlineImageXObjectGroup, [{}, [{ transform }]]])).toEqual(expected);
	expect(boxes([OPS.paintImageMaskXObjectGroup, [[{ transform }]]])).toEqual(expected);
});

it("adds up a scan cut in strips, as PDF.js really gives them", async () => {
	const strips = Array.from(
		{ length: 24 },
		(_, index) => `q 200 0 0 4 20 ${100 + index * 4} cm BI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID 00> EI Q`,
	).join("\n");
	let calls = 0;
	const ocr = async () => {
		calls++;
		return [];
	};
	const readWasm = async (name: string) => {
		const { readFile } = await import("node:fs/promises");
		return readFile(new URL(`../node_modules/pdfjs-dist/wasm/${name}`, import.meta.url));
	};
	await extractPdfText(syntheticPdf({ content: `${strips} ${textAt("Footer", 20, 20)}` }), { ocr, readWasm });
	expect(calls).toBe(1);
});
