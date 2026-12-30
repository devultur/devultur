import { describe, expect, it, vi } from "vitest";
import { pieceAt, readLineArt } from "./line-art";
import { at, box, circle, exported, grid, photographed, polyline, sheet } from "./line-art-drawing";
import type { PixelImage } from "./line-art-image";

// Each one reads whole pages, and a runner of CI takes several times longer than a laptop.
vi.setConfig({ testTimeout: 30_000 });

/** The page, darker where `light` says so. */
function lit(image: PixelImage, light: (x: number, y: number) => number): PixelImage {
	const data = new Uint8ClampedArray(image.data);
	for (let at = 0; at < data.length; at++) {
		const pixel = Math.floor(at / 4);
		if (at % 4 < 3) data[at] = data[at]! * light(pixel % image.width, Math.floor(pixel / image.width));
	}
	return { ...image, data };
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

	it("is found on a table with a grain, which has lines of its own", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		polyline(plane, circle(180, 240, 90));
		const { image } = photographed(plane);
		const data = new Uint8ClampedArray(image.data);
		for (let at = 0; at < data.length; at += 4) {
			if (data[at] !== 45) continue;
			// Orange wood: in red it's as light as the paper.
			const y = Math.floor(at / 4 / image.width);
			const isGrain = y % 14 < 3;
			data.set(isGrain ? [150, 95, 50] : [215, 150, 90], at);
		}
		const art = readLineArt({ ...image, data });
		expect(art.corners?.[0]?.x).toBeGreaterThan(140);
		expect(art.pieces).toHaveLength(2);
	});

	it("isn't a cabinet with things around it, nor a triangle", () => {
		const plane = sheet();
		polyline(plane, box(120, 60, 600, 440));
		for (const [x, y] of [
			[60, 60],
			[60, 440],
			[650, 60],
			[650, 440],
		] as const) {
			polyline(plane, circle(x, y, 36));
		}
		expect(readLineArt(exported(plane)).corners).toBeNull();
		const mountain = sheet();
		polyline(mountain, [
			{ x: 350, y: 40 },
			{ x: 620, y: 460 },
			{ x: 80, y: 460 },
			{ x: 350, y: 40 },
		]);
		expect(readLineArt(exported(mountain)).corners).toBeNull();
	});

	it.each([
		["a bit", 40, true],
		["a good part", 160, false],
	])("can have %s of a corner out of the photo", (_what, missing, isFound) => {
		const plane = sheet();
		// Turned a bit, so that only one corner goes out.
		polyline(plane, [
			{ x: 60, y: 40 },
			{ x: 640, y: 90 },
			{ x: 600, y: 470 },
			{ x: 20, y: 420 },
			{ x: 60, y: 40 },
		]);
		polyline(plane, circle(330, 250, 90));
		const { width, height, data } = exported(plane);
		const from = 20 + missing / 10;
		const cropped = new Uint8ClampedArray((width - from) * height * 4);
		for (let y = 0; y < height; y++) {
			cropped.set(data.subarray((y * width + from) * 4, (y + 1) * width * 4), y * (width - from) * 4);
		}
		const { corners } = readLineArt({ width: width - from, height, data: cropped });
		expect(corners !== null).toBe(isFound);
	});

	it("keeps a corner of the drawing when the frame is open there", () => {
		const plane = sheet();
		const curtain = circle(30, 30, 120).slice(0, 16);
		polyline(plane, [
			{ x: 40, y: 30 },
			{ x: 670, y: 30 },
			{ x: 670, y: 470 },
			{ x: 30, y: 470 },
			{ x: 30, y: 40 },
		]);
		polyline(plane, curtain);
		polyline(plane, circle(400, 250, 90));
		const art = readLineArt(exported(plane), { closeGaps: false });
		expect(art.corners).not.toBeNull();
		expect(art.pieces).toHaveLength(3);
		expect(at(art, 0.06, 0.08)).not.toBeNull();
	});

	it("keeps the thin pieces that go from side to side", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		for (const y of [150, 158, 300, 308]) {
			polyline(
				plane,
				[
					{ x: 30, y },
					{ x: 670, y },
				],
				1,
			);
		}
		// Three parts of the wall and two boards.
		expect(readLineArt(exported(plane)).pieces).toHaveLength(5);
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
