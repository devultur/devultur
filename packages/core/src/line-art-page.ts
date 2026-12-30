// The four corners of a page, and the flat rectangle between them.
import { LineArtError } from "./line-art-error";
import { flatten, type PixelImage, type Plane, type Point, type Turn, turnPoint } from "./line-art-image";

/** The longest side by default. The sizes in pixels are for a drawing like this one, and grow with it. */
export const REFERENCE_SIZE = 1600;
/** The paper kept around the drawing: near a book's fold, the frame can go outside its corners. */
const MARGIN = 70;
/** How far a phone's usual lens is from its sensor, for a sensor whose longest side is 1. */
const PHONE_LENS = 0.75;

/** The corners the app gave, on the smaller and turned page. */
export function cornersOnPage(corners: readonly Point[], image: PixelImage, gray: Plane, degrees: Turn): Point[] {
	const onPage = corners.map(({ x, y }) =>
		turnPoint({ x: (x * gray.width) / image.width, y: (y * gray.height) / image.height }, gray, degrees),
	);
	const ordered = inOrder(onPage);
	if (ordered.length === 4 && isConvex(ordered)) return ordered;
	throw new LineArtError("invalid_corners", "It needs the 4 corners of a page, and no three of them in line");
}

export function cornersOnPhoto(corners: readonly Point[], page: Plane, image: PixelImage, degrees: Turn): Point[] {
	const back = ((360 - degrees) % 360) as Turn;
	const isOnSide = degrees === 90 || degrees === 270;
	const scale = image.width / (isOnSide ? page.height : page.width);
	return corners.map((corner) => {
		const { x, y } = turnPoint(corner, page, back);
		return { x: Math.round(x * scale), y: Math.round(y * scale) };
	});
}

/** Clockwise from the top left: the corner that leaves the top side the nearest to level. */
export function inOrder(corners: readonly Point[]): Point[] {
	const middle = {
		x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
		y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length,
	};
	const angle = ({ x, y }: Point) => Math.atan2(y - middle.y, x - middle.x);
	const clockwise = [...corners].sort((left, right) => angle(left) - angle(right));
	const startingAt = (first: number) => [...clockwise.slice(first), ...clockwise.slice(0, first)];
	const level = ([a, b, c, d]: Point[]) => {
		if (!a || !b || !c || !d) return 0;
		const across = b.x - a.x + c.x - d.x;
		return across / (Math.hypot(across, b.y - a.y + c.y - d.y) || 1);
	};
	return clockwise
		.map((_, first) => startingAt(first))
		.reduce((best, order) => (level(order) > level(best) ? order : best), clockwise);
}

/** Every corner turns the same way, by 3 degrees or more, and no side is shorter than 8 pixels. */
function isConvex(corners: readonly Point[]): boolean {
	return corners.every((corner, index) => {
		const before = corners[(index + 3) % 4]!;
		const after = corners[(index + 1) % 4]!;
		const from = { x: corner.x - before.x, y: corner.y - before.y };
		const to = { x: after.x - corner.x, y: after.y - corner.y };
		const lengths = Math.hypot(from.x, from.y) * Math.hypot(to.x, to.y);
		return Math.hypot(to.x, to.y) >= 8 && (from.x * to.y - from.y * to.x) / lengths > 0.05;
	});
}

/** What is between the corners, as it looks from straight above and with paper around it. */
export function flatPage(page: Plane, corners: readonly Point[], size: number) {
	const scale = size / REFERENCE_SIZE;
	const margin = Math.round(MARGIN * scale);
	const ratio = ratioOf(corners, page);
	const inner = (share: number) => Math.max(8, Math.round((size - 2 * margin) * Math.min(1, share)));
	const width = inner(ratio) + 2 * margin;
	const height = inner(1 / ratio) + 2 * margin;
	return { flat: flatten(page, corners, { width, height, margin }), scale, margin };
}

/**
 * The width of a page for a height of 1. From an angle, its sides look shorter than they are: the four corners tell by
 * how much, when the lens is known. After "Whiteboard scanning and image enhancement", by Zhang and He.
 */
export function ratioOf(corners: readonly Point[], photo: { width: number; height: number }): number {
	const [a, b, c, d] = corners as [Point, Point, Point, Point];
	const length = (from: Point, to: Point) => Math.hypot(to.x - from.x, to.y - from.y);
	const seen = (length(a, b) + length(d, c)) / (length(a, d) + length(b, c));
	const lens = PHONE_LENS * Math.max(photo.width, photo.height);
	const ray = ({ x, y }: Point): Vector => [(x - photo.width / 2) / lens, (y - photo.height / 2) / lens, 1];
	const [topLeft, topRight, bottomRight, bottomLeft] = [ray(a), ray(b), ray(c), ray(d)];
	const diagonal = cross(topLeft, bottomRight);
	const right = dot(diagonal, bottomLeft) / dot(cross(topRight, bottomRight), bottomLeft);
	const below = dot(diagonal, topRight) / dot(cross(bottomLeft, bottomRight), topRight);
	const side = (far: Vector, depth: number) =>
		Math.hypot(far[0] * depth - topLeft[0], far[1] * depth - topLeft[1], depth - 1);
	const ratio = side(topRight, right) / side(bottomLeft, below);
	// Another lens, or a photo that was cut, can't take it far from what is seen.
	return Number.isFinite(ratio) ? Math.min(seen * 2, Math.max(seen / 2, ratio)) : seen;
}

type Vector = readonly [number, number, number];
const cross = (one: Vector, other: Vector): Vector => [
	one[1] * other[2] - one[2] * other[1],
	one[2] * other[0] - one[0] * other[2],
	one[0] * other[1] - one[1] * other[0],
];
const dot = (one: Vector, other: Vector) => one[0] * other[0] + one[1] * other[1] + one[2] * other[2];
