import { describe, expect, it, vi } from "vitest";
import { pieceAt, readLineArt, splitPiece } from "./line-art";
import { at, box, exported, photographed, polyline, room, sheet } from "./line-art-drawing";

// Each one reads whole pages, and a runner of CI takes several times longer than a laptop.
vi.setConfig({ testTimeout: 30_000 });

describe("splitPiece", () => {
	it("cuts a piece in two, and the largest part keeps its id", () => {
		const art = readLineArt(exported(room()), { corners: null });
		const ball = pieceAt(art, 180, 240);
		const cut = splitPiece(art, ball?.id ?? 0, [
			{ x: 60, y: 280 },
			{ x: 180, y: 290 },
			{ x: 300, y: 280 },
		]);
		expect(cut.pieces).toHaveLength(art.pieces.length + 1);
		expect(pieceAt(cut, 180, 200)?.id).toBe(ball?.id);
		const below = pieceAt(cut, 180, 310);
		expect(below?.id).toBe(art.pieces.length + 1);
		expect((below?.area ?? 0) + (pieceAt(cut, 180, 200)?.area ?? 0)).toBe(ball?.area);
		expect(below?.neighbors).toContain(ball?.id);
		// The original stays as it was.
		expect(pieceAt(art, 180, 310)?.id).toBe(ball?.id);
	});

	it("does nothing with a path that doesn't cross it", () => {
		const art = readLineArt(exported(room()), { corners: null });
		const ball = pieceAt(art, 180, 240)?.id ?? 0;
		const path = [
			{ x: 170, y: 240 },
			{ x: 190, y: 240 },
		];
		expect(splitPiece(art, ball, path)).toBe(art);
		expect(splitPiece(art, 999, path)).toBe(art);
		expect(splitPiece(art, ball, [])).toBe(art);
	});

	it("does nothing with a piece or a path that can't be", () => {
		const { image } = photographed(room());
		const art = readLineArt(image);
		const across = [
			{ x: 0, y: 600 },
			{ x: 1600, y: 600 },
		];
		expect(art.map[0]).toBe(0);
		expect(splitPiece(art, 0, across)).toBe(art);
		const ball = at(art, 0.23, 0.48)?.id ?? 0;
		expect(
			splitPiece(art, ball, [
				{ x: 0, y: 600 },
				{ x: Number.POSITIVE_INFINITY, y: 600 },
			]),
		).toBe(art);
		expect(
			splitPiece(art, ball, [
				{ x: Number.NaN, y: 600 },
				{ x: 1600, y: 600 },
			]),
		).toBe(art);
		// Far away is still a line across the ball.
		expect(
			splitPiece(art, ball, [
				{ x: -1e12, y: 600 },
				{ x: 1e12, y: 600 },
			]).pieces,
		).toHaveLength(5);
	});

	it("cuts in the same place however far the points are", () => {
		const art = readLineArt(exported(room()), { corners: null });
		const ball = pieceAt(art, 180, 240)?.id ?? 0;
		const halves = [150, 3000, 1e9].map((far) => {
			const cut = splitPiece(art, ball, [
				{ x: 180 - far, y: 240 - far },
				{ x: 180 + far, y: 240 + far },
			]);
			return [pieceAt(cut, 130, 270)?.area, pieceAt(cut, 230, 210)?.area] as [number, number];
		});
		for (const [one, other] of halves) expect(one / other).toBeCloseTo(1, 1);
	});

	describe("next to a line that stops too early", () => {
		/** The edge of a table that never gets to the right side. */
		const table = () => {
			const plane = sheet();
			polyline(plane, box(30, 30, 670, 470));
			polyline(plane, [
				{ x: 30, y: 300 },
				{ x: 540, y: 300 },
			]);
			return readLineArt(exported(plane), { corners: null });
		};

		it("needs only the part that is missing", () => {
			const art = table();
			const wall = pieceAt(art, 300, 100)?.id ?? 0;
			const cut = splitPiece(art, wall, [
				{ x: 538, y: 300 },
				{ x: 672, y: 302 },
			]);
			expect(cut.pieces).toHaveLength(art.pieces.length + 1);
			expect(pieceAt(cut, 300, 294)?.id).toBe(pieceAt(cut, 300, 100)?.id);
			expect(pieceAt(cut, 300, 306)?.id).toBe(pieceAt(cut, 300, 400)?.id);
			expect(pieceAt(cut, 300, 294)?.id).not.toBe(pieceAt(cut, 300, 306)?.id);
		});

		it("keeps the printed line as the border when a hand goes over it", () => {
			const art = table();
			const wall = pieceAt(art, 300, 100)?.id ?? 0;
			const path = Array.from({ length: 65 }, (_, step) => ({ x: 28 + step * 10, y: 300 + 5 * Math.sin(step) }));
			const cut = splitPiece(art, wall, path);
			expect(cut.pieces).toHaveLength(art.pieces.length + 1);
			for (let x = 60; x < 530; x += 10) {
				expect(pieceAt(cut, x, 295)?.id).toBe(pieceAt(cut, 300, 100)?.id);
				expect(pieceAt(cut, x, 305)?.id).toBe(pieceAt(cut, 300, 400)?.id);
			}
		});
	});
});
