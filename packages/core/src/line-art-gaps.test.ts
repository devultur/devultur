import { describe, expect, it, vi } from "vitest";
import { readLineArt } from "./line-art";
import { box, circle, exported, polyline, sheet } from "./line-art-drawing";

// Each one reads whole pages, and a runner of CI takes several times longer than a laptop.
vi.setConfig({ testTimeout: 30_000 });

describe("lines that stop, and what only looks like one", () => {
	it("doesn't cut the sky from the tip of a roof", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470), 1);
		const ground = [
			{ x: 30, y: 400 },
			{ x: 670, y: 400 },
		];
		const roof = [
			{ x: 250, y: 400 },
			{ x: 350, y: 50 },
			{ x: 450, y: 400 },
		];
		polyline(plane, ground, 1);
		polyline(plane, roof, 1);
		// The sky, the roof and the ground, with no line left open.
		expect(readLineArt(exported(plane)).pieces).toHaveLength(3);
	});

	it("closes the same gap at a larger size", () => {
		const plane = sheet();
		polyline(plane, box(30, 30, 670, 470));
		polyline(plane, [
			{ x: 30, y: 300 },
			{ x: 648, y: 300 },
		]);
		expect(readLineArt(exported(plane), { size: 2400 }).pieces).toHaveLength(2);
	});

	it("leaves the paper next to what sticks out of the frame outside the drawing", () => {
		const plane = sheet();
		// A page number in a circle, over the line of the frame.
		polyline(plane, [
			{ x: 372, y: 60 },
			{ x: 640, y: 60 },
			{ x: 640, y: 440 },
			{ x: 60, y: 440 },
			{ x: 60, y: 60 },
			{ x: 328, y: 60 },
		]);
		polyline(plane, circle(350, 60, 22));
		expect(readLineArt(exported(plane)).pieces).toHaveLength(2);
	});

	it("leaves the bites of a frame like a stamp outside the drawing", () => {
		const plane = sheet();
		const edge: { x: number; y: number }[] = [];
		const side = (from: { x: number; y: number }, across: number, down: number, count: number) => {
			for (let bite = 0; bite < count; bite++) {
				const [x, y] = [from.x + across * (40 * bite + 20), from.y + down * (40 * bite + 20)];
				edge.push({ x: x - across * 20, y: y - down * 20 });
				for (let step = 0; step <= 10; step++) {
					const [along, deep] = [-10 * Math.cos((step * Math.PI) / 10), 10 * Math.sin((step * Math.PI) / 10)];
					edge.push({ x: x + across * along - down * deep, y: y + down * along + across * deep });
				}
			}
		};
		side({ x: 50, y: 50 }, 1, 0, 15);
		side({ x: 650, y: 50 }, 0, 1, 10);
		side({ x: 650, y: 450 }, -1, 0, 15);
		side({ x: 50, y: 450 }, 0, -1, 10);
		polyline(plane, [...edge, edge[0]!]);
		polyline(plane, circle(350, 250, 90));
		expect(readLineArt(exported(plane)).pieces).toHaveLength(2);
	});
});
