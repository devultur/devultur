// A drawing made by code, for the tests: lines on white paper, and the photo that a person would take of it.
import { type LineArt, pieceAt } from "./line-art";
import { drawLine } from "./line-art-areas";
import { newPlane, type PixelImage, type Plane, type Point } from "./line-art-image";

export const SHEET = { width: 700, height: 500 };

export function sheet(): Plane {
	return newPlane(SHEET.width, SHEET.height);
}

/** Lines of 5 pixels, or of `2 * radius + 1`. */
export function polyline(plane: Plane, points: readonly Point[], radius = 2): void {
	points.slice(1).forEach((point, index) => {
		drawLine(plane, points[index]!, point, radius);
	});
}

export const box = (left: number, top: number, right: number, bottom: number): Point[] => [
	{ x: left, y: top },
	{ x: right, y: top },
	{ x: right, y: bottom },
	{ x: left, y: bottom },
	{ x: left, y: top },
];

export const circle = (x: number, y: number, radius: number): Point[] =>
	Array.from({ length: 61 }, (_, step) => ({
		x: x + radius * Math.cos((step * Math.PI) / 30),
		y: y + radius * Math.sin((step * Math.PI) / 30),
	}));

/** A frame with a ball, a box with a shelf in it, and a dot too small to paint. */
export function room(): Plane {
	const plane = sheet();
	polyline(plane, box(30, 30, 670, 470));
	polyline(plane, circle(180, 240, 90));
	polyline(plane, box(360, 120, 600, 380));
	polyline(plane, [
		{ x: 360, y: 250 },
		{ x: 600, y: 250 },
	]);
	return plane;
}

/** The piece at a point of the frame, from 0 to 1 on each side. */
export const at = (art: LineArt, across: number, down: number) => {
	const { margin } = art;
	return pieceAt(art, margin + across * (art.width - 2 * margin), margin + down * (art.height - 2 * margin));
};

/** Black lines on white, as a drawing program saves it. */
export function exported(plane: Plane): PixelImage {
	const data = new Uint8ClampedArray(plane.data.length * 4).fill(255);
	for (let at = 0; at < plane.data.length; at++) if (plane.data[at]) data.fill(20, at * 4, at * 4 + 3);
	return { width: plane.width, height: plane.height, data };
}

/** The sheet on a dark table, seen at an angle and with a shadow across it. `corners` are where the sheet's ones land. */
export function photographed(plane: Plane): { image: PixelImage; corners: Point[] } {
	const width = 1000;
	const height = 800;
	const data = new Uint8ClampedArray(width * height * 4).fill(255);
	const toSheet = (x: number, y: number): Point => {
		// The far side is shorter: at the top the sheet takes 760 pixels, and at the bottom 860.
		const down = (y - 90) / 620;
		const left = 130 - 60 * down;
		return { x: ((x - left) / (760 + 100 * down)) * plane.width, y: down * plane.height };
	};
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const point = toSheet(x, y);
			const column = Math.floor(point.x);
			const row = Math.floor(point.y);
			const isOnSheet = column >= 0 && row >= 0 && column < plane.width && row < plane.height;
			const paper = 235 - 90 * (x / width);
			const light = !isOnSheet ? 45 : plane.data[row * plane.width + column] ? paper * 0.2 : paper;
			data.fill(light, (y * width + x) * 4, (y * width + x) * 4 + 3);
		}
	}
	const corners = [
		{ x: 130, y: 90 },
		{ x: 890, y: 90 },
		{ x: 930, y: 710 },
		{ x: 70, y: 710 },
	];
	return { image: { width, height, data }, corners };
}

/** Lines in both ways, that make `count` by `count` boxes. */
export function grid(plane: Plane, [left, top, right, bottom]: [number, number, number, number], count: number): void {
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
