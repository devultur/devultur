import { describe, expect, it } from "vitest";
import { pieceAt, readLineArt } from "./line-art";
import { box, circle, exported, photographed, polyline, SHEET, sheet } from "./line-art-drawing";
import type { PixelImage, Plane, Point } from "./line-art-image";
import { inOrder, ratioOf } from "./line-art-page";

/** The page, darker where `light` says so. */
function lit(image: PixelImage, light: (x: number, y: number) => number): PixelImage {
	const data = new Uint8ClampedArray(image.data);
	for (let at = 0; at < data.length; at++) {
		const pixel = Math.floor(at / 4);
		if (at % 4 < 3) data[at] = data[at]! * light(pixel % image.width, Math.floor(pixel / image.width));
	}
	return { ...image, data };
}

function grid(plane: Plane, [left, top, right, bottom]: [number, number, number, number], count: number): void {
	for (let line = 0; line <= count; line++) {
		const x = left + ((right - left) * line) / count;
		const y = top + ((bottom - top) * line) / count;
		polyline(plane, [
			{ x, y: top },
			{ x, y: bottom },
		]);
		polyline(plane, [
			{ x: left, y },
			{ x: right, y },
		]);
	}
}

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

describe("the frame of a page", () => {
	it("isn't the edge of the paper, when they are close", () => {
		const plane = sheet();
		polyline(plane, box(10, 10, 690, 490));
		polyline(plane, circle(180, 240, 90));
		const { image, corners } = photographed(plane);
		const art = readLineArt(image);
		expect(art.pieces).toHaveLength(2);
		expect(art.corners?.[0]?.x).toBeGreaterThan(corners[0]!.x);
		// Neither is the edge when the app gives the corners.
		expect(readLineArt(image, { corners: art.corners }).pieces).toHaveLength(2);
	});

	it("isn't a box of the drawing", () => {
		const plane = sheet();
		grid(plane, [200, 100, 560, 400], 4);
		polyline(plane, circle(90, 90, 50));
		polyline(plane, circle(90, 400, 60));
		polyline(plane, circle(630, 250, 50));
		const image = exported(plane);
		expect(readLineArt(image).corners).toBeNull();
		expect(readLineArt(image).pieces).toHaveLength(20);
		polyline(plane, box(10, 10, 690, 490));
		const framed = readLineArt(exported(plane));
		expect(framed.corners?.[0]?.x).toBeLessThan(15);
		expect(framed.pieces).toHaveLength(20);
	});

	it("is found with a shadow over half of it", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		polyline(plane, circle(180, 240, 90));
		const { image } = photographed(plane);
		const art = readLineArt(lit(image, (x) => (x > 450 ? 0.65 : 1)));
		expect(art.corners).not.toBeNull();
		expect(art.pieces).toHaveLength(2);
	});

	it("can be drawn by hand: what is between it and a straight one isn't a piece", () => {
		const plane = sheet();
		const wavy = box(30, 30, 670, 470).flatMap((from, index, all) => {
			const to = all[index + 1];
			if (!to) return [from];
			return Array.from({ length: 40 }, (_, step) => ({
				x: from.x + ((to.x - from.x) * step) / 40 + (from.x === to.x ? 7 * Math.sin(step / 3) : 0),
				y: from.y + ((to.y - from.y) * step) / 40 + (from.y === to.y ? 7 * Math.sin(step / 3) : 0),
			}));
		});
		polyline(plane, wavy);
		polyline(plane, circle(180, 240, 90));
		const art = readLineArt(exported(plane));
		expect(art.corners).not.toBeNull();
		expect(art.pieces).toHaveLength(2);
	});

	it("isn't needed: nothing between the given corners is lost", () => {
		const plane = sheet();
		// Large and connected, and two things in the corners.
		polyline(plane, box(120, 40, 660, 460));
		polyline(plane, circle(60, 60, 40));
		polyline(plane, circle(60, 440, 40));
		const { image, corners } = photographed(plane);
		const art = readLineArt(image, { corners });
		expect(art.pieces).toHaveLength(4);
		expect(art.map[0]).toBe(0);
		// The drawing starts at the margin.
		expect(pieceAt(art, art.margin - 3, art.height / 2)).toBeNull();
		expect(pieceAt(art, art.margin + 8, art.height / 2)).not.toBeNull();
	});
});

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
