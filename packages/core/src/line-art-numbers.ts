// The drawing with a number on each piece, for a vision model or a person to name them.
import type { LineArt } from "./line-art";
import type { PaintedImage } from "./line-art-paint";

/** Digits of 3 by 5 dots, a row in each three bits. Drawn here because a worker or Node has no fonts. */
const DIGITS = [
	"111101101101111",
	"010110010010111",
	"111001111100111",
	"111001111001111",
	"101101111001001",
	"111100111001111",
	"111100111101111",
	"111001010010010",
	"111101111101111",
	"111101111001111",
];

/**
 * The lines, a pale color in each piece, and its number at its deepest point. `scale` makes the image larger than the
 * drawing: the numbers of small pieces need it.
 */
export function numberPieces(art: LineArt, { scale = 1 }: { scale?: 1 | 2 | 3 } = {}): PaintedImage {
	const width = art.width * scale;
	const height = art.height * scale;
	const data = new Uint8ClampedArray(width * height * 4).fill(255);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const at = Math.floor(y / scale) * art.width + Math.floor(x / scale);
			const light = (255 - art.ink[at]!) / 255;
			const pale = paleOf(art.map[at]!);
			for (let channel = 0; channel < 3; channel++) data[(y * width + x) * 4 + channel] = pale[channel]! * light;
		}
	}
	for (const { id, center, radius } of art.pieces) {
		const digits = `${id}`;
		// Four dots per digit, one of them the space.
		const fitting = Math.floor((radius * 1.8 * scale) / (digits.length * 4));
		const dot = Math.min(4 * scale, Math.max(2, fitting));
		const left = Math.round(center.x * scale - ((digits.length * 4 - 1) * dot) / 2);
		const top = Math.round(center.y * scale - (5 * dot) / 2);
		[...digits].forEach((digit, index) => {
			drawDigit({ width, height, data }, Number(digit), left + index * 4 * dot, top, dot);
		});
	}
	return { width, height, data };
}

/** Next to each other, two pieces with near numbers get colors that are far apart. */
function paleOf(id: number): readonly number[] {
	if (!id) return [255, 255, 255];
	const turn = id * 2.399963;
	return [0, 2.094, 4.189].map((phase) => Math.round(222 + 30 * Math.cos(turn + phase)));
}

function drawDigit(image: PaintedImage, digit: number, left: number, top: number, dot: number): void {
	const dots = DIGITS[digit]!;
	for (let y = 0; y < 5 * dot; y++) {
		for (let x = 0; x < 3 * dot; x++) {
			if (dots[Math.floor(y / dot) * 3 + Math.floor(x / dot)] !== "1") continue;
			const column = left + x;
			const row = top + y;
			if (column < 0 || row < 0 || column >= image.width || row >= image.height) continue;
			image.data.set([190, 0, 0], (row * image.width + column) * 4);
		}
	}
}
