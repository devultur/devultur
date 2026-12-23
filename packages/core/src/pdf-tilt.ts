// How far off level a scanned page is. Rows alone don't tell: over a wide space, a word is as level with its own row on a
// page at one angle as with the next one at another. Columns do, since their edges drift with the height of the page.

/** A box measured along the way the page reads, and down from its top. */
export interface Leveled {
	start: number;
	end: number;
	middle: number;
	height: number;
}

const degrees = (value: number) => Math.tan((value * Math.PI) / 180);
const MOST = 5;
const STEP = 0.05;
// How much of the text's height counts as the same place.
const SHARPNESS = 0.25;
const ENOUGH_BOXES = 3000;
// A page this close to level is: boxes around ink aren't exact.
const AS_GOOD = 0.97;
// Angles that explain the page nearly as well as the best one, and aren't next to it.
const RIVAL = 0.9;
const RIVAL_STEP = 0.5;
const MOST_RIVALS = 5;

export const median = (values: number[]) => [...values].sort((one, other) => one - other)[values.length >> 1] ?? 0;

/** How much the positions gather in a few places: higher when there are fewer, fuller ones. */
function gathering(positions: Float64Array, size: number): number {
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (const position of positions) {
		low = Math.min(low, position);
		high = Math.max(high, position);
	}
	const places = new Float64Array(Math.ceil((high - low) / size) + 2);
	for (const position of positions) {
		// Shared between the two nearest places, so none falls between them.
		const at = (position - low) / size;
		const place = Math.floor(at);
		places[place] = (places[place] ?? 0) + place + 1 - at;
		places[place + 1] = (places[place + 1] ?? 0) + at - place;
	}
	let total = 0;
	for (const count of places) total += count * count;
	return total;
}

export interface Tilt {
	/** How much a row goes down for each step along it. */
	slope: number;
	/** Other slopes that explain the page nearly as well. */
	rivals: number[];
}

export function tiltOf(all: readonly Leveled[]): Tilt {
	const boxes = all.length > ENOUGH_BOXES ? all.slice(0, ENOUGH_BOXES) : all;
	if (boxes.length < 2) return { slope: 0, rivals: [] };
	const size = Math.max(1e-3, median(boxes.map(({ height }) => height)) * SHARPNESS);
	const scoreOf = (slope: number) => {
		const level = Float64Array.from(boxes, ({ start, end, middle }) => middle - (slope * (start + end)) / 2);
		const starts = Float64Array.from(boxes, ({ start, middle }) => start + slope * middle);
		const ends = Float64Array.from(boxes, ({ end, middle }) => end + slope * middle);
		return gathering(level, size) * (gathering(starts, size) + gathering(ends, size));
	};
	const count = Math.round(MOST / STEP);
	const angles = Array.from({ length: 2 * count + 1 }, (_, index) => (index - count) * STEP);
	const scores = angles.map((angle) => ({ angle, score: scoreOf(degrees(angle)) }));
	const best = scores.reduce((one, other) => {
		if (other.score !== one.score) return other.score > one.score ? other : one;
		return Math.abs(other.angle) < Math.abs(one.angle) ? other : one;
	});
	const level = scores[count]?.score ?? 0;
	const angle = level >= best.score * AS_GOOD ? 0 : best.angle;
	const isPeak = (index: number) => {
		const score = scores[index]?.score ?? 0;
		return score >= (scores[index - 1]?.score ?? 0) && score >= (scores[index + 1]?.score ?? 0);
	};
	const rivals = scores
		.filter(({ angle: other, score }, index) => {
			return Math.abs(other - angle) >= RIVAL_STEP && score >= best.score * RIVAL && isPeak(index);
		})
		.sort((one, other) => other.score - one.score)
		.slice(0, MOST_RIVALS);
	return { slope: degrees(angle), rivals: rivals.map((rival) => degrees(rival.angle)) };
}
