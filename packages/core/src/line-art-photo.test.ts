import { describe, expect, it, vi } from "vitest";
import { pieceAt, readLineArt } from "./line-art";
import { box, circle, exported, grid, photographed, polyline, SHEET, sheet } from "./line-art-drawing";
import type { Point } from "./line-art-image";
import { inOrder, ratioOf } from "./line-art-page";

// Each one reads whole pages, and a runner of CI takes several times longer than a laptop.
vi.setConfig({ testTimeout: 30_000 });

/** An A4 on its side, 297 by 210, as a phone sees it from an angle. */
function seenFrom(elevation: number, turned: number): Point[] {
	const [up, around] = [elevation, turned].map((degrees) => (degrees * Math.PI) / 180) as [number, number];
	return box(-148.5, -105, 148.5, 105)
		.slice(0, 4)
		.map(({ x, y }) => {
			const across = x * Math.cos(around) - y * Math.sin(around);
			const down = x * Math.sin(around) + y * Math.cos(around);
			const depth = 450 - down * Math.cos(up);
			return { x: 1000 + (1500 * across) / depth, y: 750 + (1500 * down * Math.sin(up)) / depth };
		});
}

describe("the shape of a page", () => {
	it.each([
		[90, 0],
		[75, 0],
		[60, 20],
		[45, 10],
		[35, 30],
	])("is the real one, seen from %s degrees and turned %s", (elevation, turned) => {
		expect(ratioOf(inOrder(seenFrom(elevation, turned)), { width: 2000, height: 1500 })).toBeCloseTo(297 / 210, 2);
	});

	it("comes the right side up when the page is turned", () => {
		const corners = seenFrom(50, 30);
		expect(inOrder([corners[2]!, corners[0]!, corners[3]!, corners[1]!])).toEqual(corners);
	});

	it("keeps a circle round on a long page", () => {
		const plane = sheet();
		polyline(plane, box(30, 180, 670, 300));
		polyline(plane, circle(200, 240, 40));
		const corners = box(30, 180, 670, 300).slice(0, 4);
		const art = readLineArt(exported(plane), { corners });
		expect(Math.max(art.width, art.height)).toBe(1600);
		const ball = pieceAt(art, art.margin + (170 / 640) * (art.width - 2 * art.margin), art.height / 2);
		const inBall = [...art.map.keys()].filter((at) => art.map[at] === ball?.id);
		const columns = new Set(inBall.map((at) => at % art.width)).size;
		const rows = new Set(inBall.map((at) => Math.floor(at / art.width))).size;
		expect(columns / rows).toBeCloseTo(1, 1);
	});
});

describe("ink and paint", () => {
	it("keeps what is all black, also when it's large", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		polyline(plane, circle(500, 250, 80));
		for (let y = 170; y < 330; y++) plane.data.fill(1, y * SHEET.width + 100, y * SHEET.width + 260);
		const { image } = photographed(plane);
		const art = readLineArt(image);
		expect(art.pieces).toHaveLength(2);
		const across = art.margin + ((180 - 30) / 640) * (art.width - 2 * art.margin);
		expect(art.ink[Math.round(art.height / 2) * art.width + Math.round(across)]).toBeGreaterThan(200);
	});

	it("puts the center of a piece on its paper, not on the black next to it", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		polyline(plane, circle(350, 250, 120));
		for (let point = 0; point < plane.data.length; point++) {
			const [x, y] = [point % SHEET.width, Math.floor(point / SHEET.width)];
			if (Math.hypot(x - 350, y - 250) < 80) plane.data[point] = 1;
		}
		const art = readLineArt(exported(plane));
		expect(art.pieces).toHaveLength(2);
		for (const { center } of art.pieces) expect(art.ink[center.y * art.width + center.x]).toBe(0);
	});

	it("doesn't cut the wall from the corners of something black", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		for (let y = 240; y < 470; y++) plane.data.fill(1, y * SHEET.width + 250, y * SHEET.width + 450);
		polyline(plane, [
			{ x: 30, y: 215 },
			{ x: 670, y: 215 },
		]);
		// Above the shelf and below it.
		expect(readLineArt(exported(plane)).pieces).toHaveLength(2);
	});

	it.each([
		["red", [214, 40, 40]],
		["blue", [40, 80, 200]],
		["yellow", [250, 220, 60]],
	])("doesn't take a part that is already %s for ink", (_name, color) => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		grid(plane, [100, 100, 400, 400], 5);
		const image = exported(plane);
		const data = new Uint8ClampedArray(image.data);
		for (let at = 0; at < plane.data.length; at++) {
			const [x, y] = [at % SHEET.width, Math.floor(at / SHEET.width)];
			if (!plane.data[at] && x > 100 && x < 400 && y > 100 && y < 400) data.set(color, at * 4);
		}
		expect(readLineArt({ ...image, data }).pieces).toHaveLength(26);
	});

	it.each([1, 2, 5])("closes a gap of %s pixels", (gap) => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470), 1);
		polyline(
			plane,
			[
				{ x: 30, y: 300 },
				{ x: 667 - gap, y: 300 },
			],
			1,
		);
		const image = exported(plane);
		expect(readLineArt(image, { corners: null, closeGaps: false }).pieces).toHaveLength(2);
		expect(readLineArt(image, { corners: null }).pieces).toHaveLength(3);
	});
});
