// Where a page draws its images, worked out from its operators: telling a scan from a logo shouldn't cost drawing it.
import type { OPS, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PdfBox } from "./documents";

type Matrix = readonly number[];
interface Operators {
	fnArray: number[];
	argsArray: unknown[];
}

const multiply = (m: Matrix, n: Matrix): Matrix => {
	const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m;
	const [g = 1, h = 0, i = 0, j = 1, k = 0, l = 0] = n;
	return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
};

/** The square every image fills, on the displayed page. */
function boxOf(matrix: Matrix): PdfBox {
	const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = matrix;
	const x = Math.min(0, a, c, a + c) + e;
	const y = Math.min(0, b, d, b + d) + f;
	return { x, y, width: Math.abs(a) + Math.abs(c), height: Math.abs(b) + Math.abs(d) };
}

const isImage = (operator: number, ops: typeof OPS) =>
	operator === ops.paintImageXObject ||
	operator === ops.paintInlineImageXObject ||
	operator === ops.paintImageMaskXObject ||
	operator === ops.paintImageXObjectRepeat ||
	operator === ops.paintImageMaskXObjectRepeat ||
	operator === ops.paintInlineImageXObjectGroup ||
	operator === ops.paintImageMaskXObjectGroup;

/** The transforms an operator draws images with. PDF.js joins equal or small ones, like a scan's strips, in one. */
function placements(ops: typeof OPS, operator: number, args: unknown): Matrix[] {
	const list = (args ?? []) as unknown[];
	const at = (positions: unknown, scale: Matrix) => {
		const points = positions as ArrayLike<number>;
		return Array.from({ length: points.length / 2 }, (_, index) => [
			...scale,
			points[index * 2] ?? 0,
			points[index * 2 + 1] ?? 0,
		]);
	};
	const each = (images: unknown) => (images as { transform: Matrix }[]).map(({ transform }) => transform);
	switch (operator) {
		case ops.paintImageXObject:
		case ops.paintInlineImageXObject:
		case ops.paintImageMaskXObject:
			return [[1, 0, 0, 1, 0, 0]];
		case ops.paintImageXObjectRepeat:
			return at(list[3], [list[1] as number, 0, 0, list[2] as number]);
		case ops.paintImageMaskXObjectRepeat:
			return at(list[5], list.slice(1, 5) as number[]);
		case ops.paintInlineImageXObjectGroup:
			return each(list[1]);
		case ops.paintImageMaskXObjectGroup:
			return each(list[0]);
		default:
			return [];
	}
}

export function imageBoxes({ fnArray, argsArray }: Operators, ops: typeof OPS, base: Matrix): PdfBox[] {
	const boxes: PdfBox[] = [];
	const saved: Matrix[] = [];
	let current = base;
	for (const [index, operator] of fnArray.entries()) {
		const args = argsArray[index];
		if (operator === ops.save || operator === ops.paintFormXObjectBegin) saved.push(current);
		if (operator === ops.restore || operator === ops.paintFormXObjectEnd) current = saved.pop() ?? base;
		if (operator === ops.transform) current = multiply(current, args as Matrix);
		if (operator === ops.paintFormXObjectBegin) current = multiply(current, (args as Matrix[])[0] ?? []);
		for (const placement of placements(ops, operator, args)) boxes.push(boxOf(multiply(current, placement)));
	}
	return boxes;
}

interface PageImages {
	/** In points of the displayed page, and cut to it. */
	boxes: PdfBox[];
	/** Something is filled with a pattern that draws an image: it may be anywhere. */
	hasPattern: boolean;
	/** To be asked once the page is drawn: whether an image couldn't be decoded, which leaves its place blank. */
	haveFailed: () => boolean;
}

const isPatternOf = (args: unknown, ops: typeof OPS) => {
	const [kind, , pattern] = (args ?? []) as [unknown, unknown, Operators | undefined];
	return kind === "TilingPattern" && !!pattern?.fnArray?.some((operator) => isImage(operator, ops));
};

export async function imagesOf(page: PDFPageProxy, ops: typeof OPS): Promise<PageImages> {
	const { width, height, transform } = page.getViewport({ scale: 1 });
	const operators = await page.getOperatorList({ annotationMode: 0, intent: "print" });
	const { fnArray, argsArray } = operators;
	const boxes = imageBoxes(operators, ops, transform).flatMap((box) => {
		const x = Math.max(0, box.x);
		const y = Math.max(0, box.y);
		const visible = {
			x,
			y,
			width: Math.min(width, box.x + box.width) - x,
			height: Math.min(height, box.y + box.height) - y,
		};
		return visible.width > 0 && visible.height > 0 ? [visible] : [];
	});
	// Asked before the page is drawn: PDF.js forgets its images right after.
	const failed = new Set<string>();
	for (const [index, operator] of fnArray.entries()) {
		if (!isImage(operator, ops)) continue;
		const [image] = (argsArray[index] ?? []) as [string | { data?: unknown } | undefined];
		const id = typeof image === "string" ? image : image?.data;
		if (typeof id !== "string") continue;
		(id.startsWith("g_") ? page.commonObjs : page.objs).get(id, (data: unknown) => {
			if (!data) failed.add(id);
		});
	}
	const hasPattern = argsArray.some((args, index) => {
		const operator = fnArray[index];
		return (operator === ops.setFillColorN || operator === ops.setStrokeColorN) && isPatternOf(args, ops);
	});
	return { boxes, hasPattern, haveFailed: () => failed.size > 0 };
}
