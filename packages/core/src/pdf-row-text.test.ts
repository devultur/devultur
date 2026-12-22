import { expect, it } from "vitest";
import { type RowRun, readRow } from "./pdf-row-text";

/** Pieces of a row, each with where it starts and how long it is, at 12 points. */
const read = (...pieces: [text: string, start: number, length: number][]) =>
	readRow(
		pieces.map(([text, start, length]): RowRun => {
			const item = { text, direction: "ltr", x: start, y: 0, width: length, height: 12 };
			return { item, start, end: start + length, baseline: 0, size: 12, em: 12 };
		}),
	).text;

it("reads a row in Hebrew from the right, and its numbers from the left", () => {
	expect(read(["אבגד", 280, 30], ["12", 40, 13.344], [".34", 53.344, 16.7])).toBe("אבגד 12.34");
	expect(read(["9.50", 40, 23], ["1.20", 120, 23], ["סכום", 280, 30])).toBe("סכום 1.20 9.50");
	expect(read(["גד", 280, 14], ["אב", 294, 14], ["הו", 260, 14])).toBe("אבגד הו");
});

it("keeps the words of the other language in their order", () => {
	expect(read(["Net", 40, 18], ["30", 61, 13], ["days", 78, 24], ["תנאי תשלום לחשבונית", 280, 120])).toBe(
		"תנאי תשלום לחשבונית Net 30 days",
	);
	expect(read(["Customer name", 40, 80], ["כהן", 200, 20], ["דוד", 224, 20])).toBe("Customer name דוד כהן");
});
