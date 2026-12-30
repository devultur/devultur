// Pixels of a photo: gray, smaller, turned, flattened. Everything is a plain typed array, so it runs in a browser, a
// web worker or Node.

/** Four bytes per pixel (red, green, blue, opacity), like the browser's `ImageData`. */
export interface PixelImage {
	width: number;
	height: number;
	data: Uint8ClampedArray | Uint8Array;
}
export interface Point {
	x: number;
	y: number;
}
/** One byte per pixel: a level of gray, or a mask of 0 and 1. */
export interface Plane {
	width: number;
	height: number;
	data: Uint8Array;
}
export type Turn = 0 | 90 | 180 | 270;

export const newPlane = (width: number, height: number): Plane => ({
	width,
	height,
	data: new Uint8Array(width * height),
});

/**
 * Grays of an image no longer than `longSide`, averaging the pixels that become one. What's transparent is white paper.
 * The lightest channel is the gray: a red or a blue that is already painted isn't as dark as a line.
 */
export function toGray(image: PixelImage, longSide: number, channel = Math.max): Plane {
	const scale = Math.max(1, Math.max(image.width, image.height) / longSide);
	const gray = newPlane(Math.max(1, Math.round(image.width / scale)), Math.max(1, Math.round(image.height / scale)));
	const edges = (from: number, to: number) =>
		Array.from({ length: to + 1 }, (_, index) => Math.round((index * from) / to));
	const columns = edges(image.width, gray.width);
	const rows = edges(image.height, gray.height);
	for (let y = 0; y < gray.height; y++) {
		for (let x = 0; x < gray.width; x++) {
			gray.data[y * gray.width + x] = averageGray(
				image,
				[columns[x]!, rows[y]!, columns[x + 1]!, rows[y + 1]!],
				channel,
			);
		}
	}
	return gray;
}

function averageGray(
	{ data, width }: PixelImage,
	[left, top, right, bottom]: readonly [number, number, number, number],
	channel: (...values: number[]) => number,
): number {
	let sum = 0;
	for (let y = top; y < bottom; y++) {
		for (let at = (y * width + left) * 4, end = (y * width + right) * 4; at < end; at += 4) {
			const opacity = data[at + 3]! / 255;
			const light = channel(data[at]!, data[at + 1]!, data[at + 2]!);
			sum += light * opacity + 255 * (1 - opacity);
		}
	}
	return Math.round(sum / ((right - left) * (bottom - top)));
}

/** Turned clockwise. */
export function turn(plane: Plane, degrees: Turn): Plane {
	if (degrees === 0) return plane;
	const { width, height, data } = plane;
	const turned = degrees === 180 ? newPlane(width, height) : newPlane(height, width);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const target = turnPoint({ x, y }, { width, height }, degrees);
			turned.data[target.y * turned.width + target.x] = data[y * width + x]!;
		}
	}
	return turned;
}

/** Where a pixel of an image is once the image is turned. */
export function turnPoint({ x, y }: Point, size: { width: number; height: number }, degrees: Turn): Point {
	if (degrees === 90) return { x: size.height - 1 - y, y: x };
	if (degrees === 180) return { x: size.width - 1 - x, y: size.height - 1 - y };
	if (degrees === 270) return { x: y, y: size.width - 1 - x };
	return { x, y };
}

/** The average of the square of side `2 * radius + 1` around each pixel, or of its part inside the image. */
export function blur({ width, height, data }: Plane, radius: number): Plane {
	// Sums of everything above and to the left: each square is then four reads, whatever its size.
	const sums = new Float64Array((width + 1) * (height + 1));
	for (let y = 0; y < height; y++) {
		let row = 0;
		for (let x = 0; x < width; x++) {
			row += data[y * width + x]!;
			sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1]! + row;
		}
	}
	const blurred = newPlane(width, height);
	for (let y = 0; y < height; y++) {
		const top = Math.max(0, y - radius) * (width + 1);
		const bottom = Math.min(height, y + radius + 1) * (width + 1);
		const rowCount = (bottom - top) / (width + 1);
		for (let x = 0; x < width; x++) {
			const left = Math.max(0, x - radius);
			const right = Math.min(width, x + radius + 1);
			const sum = sums[bottom + right]! - sums[bottom + left]! - sums[top + right]! + sums[top + left]!;
			blurred.data[y * width + x] = Math.round(sum / (rowCount * (right - left)));
		}
	}
	return blurred;
}

/** The lightest pixel of the square around each one. */
export function lightest(plane: Plane, radius: number): Plane {
	const { width, height } = plane;
	const rows = newPlane(width, height);
	for (let y = 0; y < height; y++) slideMax(plane.data, rows.data, y * width, 1, width, radius);
	const both = newPlane(width, height);
	for (let x = 0; x < width; x++) slideMax(rows.data, both.data, x, width, height, radius);
	return both;
}

/** The maximum of a window that slides over one row or column. `queue` keeps the places that can still be the maximum. */
function slideMax(from: Uint8Array, to: Uint8Array, start: number, step: number, length: number, radius: number) {
	const queue = new Int32Array(length);
	let head = 0;
	let tail = 0;
	for (let next = 0, at = 0; at < length; at++) {
		for (; next < length && next <= at + radius; next++) {
			const value = from[start + next * step]!;
			while (tail > head && from[start + queue[tail - 1]! * step]! <= value) tail--;
			queue[tail++] = next;
		}
		while (queue[head]! < at - radius) head++;
		to[start + at * step] = from[start + queue[head]! * step]!;
	}
}

/** The lines on paper lit evenly: what the shadows, the paper's tone and the other side of the page add goes away. */
export function evenLight(gray: Plane, radius: number): Plane {
	const near = blur(lightest(gray, radius), radius * 2);
	// In the middle of something black there's no paper near: far from it there is.
	const far = blur(lightest(gray, radius * 30), radius * 10);
	const even = newPlane(gray.width, gray.height);
	for (let at = 0; at < even.data.length; at++) {
		even.data[at] = Math.min(255, Math.round((gray.data[at]! * 255) / Math.max(1, near.data[at]!, far.data[at]! / 2)));
	}
	return even;
}

/**
 * The part of the image between four corners, from the top left and clockwise, as a flat rectangle of that size. The
 * corners land `margin` pixels inside it.
 */
export function flatten(
	plane: Plane,
	corners: readonly Point[],
	size: { width: number; height: number; margin: number },
) {
	const { width, height, margin } = size;
	const targets = [
		{ x: margin, y: margin },
		{ x: width - margin, y: margin },
		{ x: width - margin, y: height - margin },
		{ x: margin, y: height - margin },
	];
	const [a, b, c, d, e, f, g, h] = perspective(targets, corners) as [
		number,
		number,
		number,
		number,
		number,
		number,
		number,
		number,
	];
	const flat = newPlane(width, height);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const depth = g * x + h * y + 1;
			flat.data[y * width + x] = sample(plane, (a * x + b * y + c) / depth, (d * x + e * y + f) / depth);
		}
	}
	return flat;
}

/** Between the four pixels around it. Outside the image it's white paper. */
function sample({ width, height, data }: Plane, x: number, y: number): number {
	if (!(x >= 0 && y >= 0 && x <= width - 1 && y <= height - 1)) return 255;
	const left = Math.min(width - 2, Math.floor(x));
	const top = Math.min(height - 2, Math.floor(y));
	const at = top * width + left;
	const across = x - left;
	const down = y - top;
	const above = data[at]! * (1 - across) + data[at + 1]! * across;
	const below = data[at + width]! * (1 - across) + data[at + width + 1]! * across;
	return Math.round(above * (1 - down) + below * down);
}

/** The eight numbers of the perspective that takes each point of `from` to the one of `to`. */
function perspective(from: readonly Point[], to: readonly Point[]): number[] {
	const rows = from.flatMap(({ x, y }, index) => {
		const target = to[index]!;
		return [
			[x, y, 1, 0, 0, 0, -x * target.x, -y * target.x, target.x],
			[0, 0, 0, x, y, 1, -x * target.y, -y * target.y, target.y],
		];
	});
	for (let column = 0; column < 8; column++) {
		let pivot = column;
		for (let row = column + 1; row < 8; row++) {
			if (Math.abs(rows[row]![column]!) > Math.abs(rows[pivot]![column]!)) pivot = row;
		}
		[rows[column], rows[pivot]] = [rows[pivot]!, rows[column]!];
		const divisor = rows[column]![column]!;
		if (Math.abs(divisor) < 1e-9) throw new RangeError("The corners don't make a page: three of them are in line");
		for (let row = 0; row < 8; row++) {
			if (row === column) continue;
			const factor = rows[row]![column]! / divisor;
			for (let cell = column; cell < 9; cell++) rows[row]![cell]! -= factor * rows[column]![cell]!;
		}
	}
	return rows.map((row, index) => row[8]! / row[index]!);
}
