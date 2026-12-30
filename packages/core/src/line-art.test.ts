import { describe, expect, it, vi } from "vitest";
import { LineArtError, pieceAt, readLineArt } from "./line-art";
import { at, box, circle, exported, photographed, polyline, room, sheet } from "./line-art-drawing";
import { type PixelImage, toGray, turn } from "./line-art-image";

// Each one reads whole pages, and a runner of CI takes several times longer than a laptop.
vi.setConfig({ testTimeout: 30_000 });

const turned = (image: PixelImage, degrees: 90 | 180 | 270): PixelImage => {
	const gray = turn(toGray(image, 1e6), degrees);
	const data = new Uint8ClampedArray(gray.data.length * 4).fill(255);
	gray.data.forEach((value, index) => {
		data.fill(value, index * 4, index * 4 + 3);
	});
	return { width: gray.width, height: gray.height, data };
};

describe("readLineArt", () => {
	it("finds the frame in a photo taken at an angle, with a shadow, and the pieces inside", () => {
		const { image } = photographed(room());
		const art = readLineArt(image);
		// The wall, the ball and the two parts of the box: nothing of the table or the paper around the frame.
		expect(art.pieces).toHaveLength(4);
		expect(art.width / art.height).toBeCloseTo(640 / 440, 0);
		const [wall, ball, above, below] = [
			at(art, 0.5, 0.05),
			at(art, 0.23, 0.48),
			at(art, 0.7, 0.35),
			at(art, 0.7, 0.65),
		];
		expect(new Set([wall?.id, ball?.id, above?.id, below?.id]).size).toBe(4);
		expect(wall?.neighbors).toHaveLength(3);
		expect(above?.neighbors).toEqual([wall?.id, below?.id].sort());
		expect(art.map[0]).toBe(0);
		// The corners are told on the photo, so an app can show them there.
		expect(art.corners?.[0]?.x).toBeGreaterThan(130);
		expect(art.corners?.[0]?.x).toBeLessThan(190);
	});

	it.each([90, 180, 270] as const)("reads a photo on its side, turned %s degrees", (degrees) => {
		const { image } = photographed(room());
		const straight = readLineArt(image);
		const back = ((360 - degrees) % 360) as 90 | 180 | 270;
		const art = readLineArt(turned(image, back), { turn: degrees });
		expect(art.pieces).toHaveLength(4);
		expect(Math.abs(art.width - straight.width)).toBeLessThan(5);
		const ball = at(art, 0.23, 0.48);
		expect(ball?.area).toBeGreaterThan((at(straight, 0.23, 0.48)?.area ?? 0) * 0.97);
		// Reading it again with the corners it found gives the same.
		const again = readLineArt(turned(image, back), { turn: degrees, corners: art.corners });
		expect(again.pieces).toHaveLength(4);
		expect(at(again, 0.23, 0.48)?.id).toBe(ball?.id);
	});

	it("takes the corners from the app, in any order, for a page without a frame", () => {
		const plane = sheet();
		polyline(plane, circle(180, 240, 90));
		polyline(plane, box(360, 120, 600, 380));
		const { image, corners } = photographed(plane);
		const [a, b, c, d] = corners as [
			(typeof corners)[0],
			(typeof corners)[0],
			(typeof corners)[0],
			(typeof corners)[0],
		];
		// A bit inside the sheet, or the table's edge is a line too.
		const inner = [
			{ x: c.x - 15, y: c.y - 12 },
			{ x: a.x + 15, y: a.y + 12 },
			{ x: d.x + 15, y: d.y - 12 },
			{ x: b.x - 15, y: b.y + 12 },
		];
		const art = readLineArt(image, { corners: inner });
		const ball = at(art, 0.25, 0.48);
		const square = at(art, 0.68, 0.5);
		const paper = at(art, 0.5, 0.05);
		expect(new Set([ball?.id, square?.id, paper?.id]).size).toBe(3);
	});

	it("reads an exported drawing as it is", () => {
		const art = readLineArt(exported(room()), { corners: null });
		expect(art).toMatchObject({ width: 700, height: 500, corners: null });
		// The paper outside the frame is one more.
		expect(art.pieces).toHaveLength(5);
		expect(pieceAt(art, 5, 5)?.id).not.toBe(pieceAt(art, 50, 50)?.id);
		expect(pieceAt(art, -1, 5)).toBeNull();
		expect(pieceAt(art, 700, 5)).toBeNull();
		expect(pieceAt(art, Number.NaN, 5)).toBeNull();
	});

	it("doesn't take a round drawing for a frame", () => {
		const plane = sheet();
		polyline(plane, circle(350, 250, 220));
		polyline(plane, circle(350, 250, 60));
		const art = readLineArt(exported(plane));
		expect(art.corners).toBeNull();
		expect(art.pieces).toHaveLength(3);
	});

	it("goes on with a line that stops before the next one, and not with a stroke in the middle of a thing", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		// The edge of a table, 22 pixels short.
		polyline(plane, [
			{ x: 30, y: 300 },
			{ x: 648, y: 300 },
		]);
		// A crease.
		polyline(plane, [
			{ x: 200, y: 130 },
			{ x: 300, y: 130 },
		]);
		const image = exported(plane);
		expect(readLineArt(image, { corners: null }).pieces).toHaveLength(3);
		expect(readLineArt(image, { corners: null, closeGaps: false }).pieces).toHaveLength(2);
	});

	it("leaves the hole of a letter with what's around it", () => {
		const plane = room();
		polyline(plane, circle(480, 180, 5));
		const art = readLineArt(exported(plane), { corners: null });
		expect(art.pieces).toHaveLength(5);
		expect(pieceAt(art, 480, 180)?.id).toBe(pieceAt(art, 400, 180)?.id);
	});

	it("gives every pixel under a line to a piece, and keeps the center inside", () => {
		const art = readLineArt(exported(room()), { corners: null });
		expect(art.map.includes(0)).toBe(false);
		expect(art.pieces.reduce((sum, { area }) => sum + area, 0)).toBe(700 * 500);
		for (const { id, center, radius } of art.pieces) {
			expect(pieceAt(art, center.x, center.y)?.id).toBe(id);
			expect(radius).toBeGreaterThan(10);
		}
	});

	it.each<[string, PixelImage, string]>([
		["a blank page", exported(sheet()), "no_lines"],
		["pixels that don't fit the size", { width: 100, height: 100, data: new Uint8Array(100) }, "invalid_image"],
		["no size", { width: 0, height: 0, data: new Uint8Array() }, "invalid_image"],
	])("says what is wrong with %s", (_what, image, code) => {
		expect(() => readLineArt(image)).toThrow(expect.objectContaining({ name: "LineArtError", code }));
		expect(() => readLineArt(image)).toThrow(LineArtError);
	});

	it.each<[string, [number, number][]]>([
		[
			"three",
			[
				[100, 100],
				[900, 100],
				[900, 700],
			],
		],
		[
			"two equal ones",
			[
				[100, 100],
				[100, 100],
				[900, 700],
				[100, 700],
			],
		],
		[
			"three in line",
			[
				[100, 100],
				[500, 100],
				[900, 100],
				[100, 700],
			],
		],
		[
			"one inside the other three",
			[
				[100, 100],
				[900, 100],
				[300, 250],
				[100, 700],
			],
		],
		[
			"one that isn't a number",
			[
				[100, 100],
				[900, 100],
				[Number.NaN, 700],
				[100, 700],
			],
		],
		[
			"one that never ends",
			[
				[100, 100],
				[900, 100],
				[Number.POSITIVE_INFINITY, 700],
				[100, 700],
			],
		],
	])("refuses corners that don't make a page: %s", (_what, corners) => {
		const { image } = photographed(room());
		expect(() => readLineArt(image, { corners: corners.map(([x, y]) => ({ x, y })) })).toThrow(
			expect.objectContaining({ name: "LineArtError", code: "invalid_corners" }),
		);
	});

	it("takes the same turn however it's written, and refuses half a turn of the wrist", () => {
		const { image } = photographed(room());
		const read = (turn: number) => readLineArt(image, { turn: turn as 0, size: 400 });
		expect(read(-90)).toEqual(read(270));
		expect(read(360)).toEqual(read(0));
		expect(() => read(45)).toThrow(RangeError);
	});

	it("says when it's a texture and not a drawing", () => {
		const plane = sheet();
		for (let x = 4; x < 700; x += 8)
			polyline(
				plane,
				[
					{ x, y: 0 },
					{ x, y: 499 },
				],
				0,
			);
		for (let y = 4; y < 500; y += 8)
			polyline(
				plane,
				[
					{ x: 0, y },
					{ x: 699, y },
				],
				0,
			);
		expect(() => readLineArt(exported(plane), { corners: null })).toThrow(
			expect.objectContaining({ code: "too_many_pieces" }),
		);
	});

	it("goes to a worker and back", () => {
		const art = readLineArt(exported(room()), { corners: null });
		expect(structuredClone(art)).toEqual(art);
	});
});
