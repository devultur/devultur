// What a lone dash is: the minus sign of the number beside it, or what an empty cell has. A sign goes along with its
// number, farther left the longer it is, while an empty cell's dash is always where its column says.
import { isAmount, isClosing, isDash, isFirstGroups, isNextGroup, isNumber, isOpening } from "./pdf-table-numbers";
import { endOf, NEARER, type Placed } from "./pdf-table-pieces";
import { median } from "./pdf-tilt";

// In heights of the text.
const FARTHEST_SIGN = 1.7;
const SAME_GAP = 0.25;
const SAME_EDGE = 0.3;
const ENOUGH_SIGNS = 3;
const MOST = 0.75;
const ENOUGH_PLAIN = 3;

interface Dash {
	word: Placed;
	end: number;
	/** Where the number after it ends. */
	column: number;
	/** To what follows, that number or its currency. 0 when they're in one text, as "- 12,50" is. */
	gap: number;
	/** To the number itself. A currency may have a place of its own, as far from any number as the column says. */
	numberGap: number;
}

/** Whether at least `count` of the values, which go up, are within `reach` of `at`. */
function hasNear(values: number[], at: number, reach: number, count: number): boolean {
	let [low, high] = [0, values.length];
	while (low < high) {
		const middle = (low + high) >> 1;
		if ((values[middle] ?? 0) < at - reach) low = middle + 1;
		else high = middle;
	}
	return (values[low + count - 1] ?? Number.POSITIVE_INFINITY) <= at + reach;
}

/** Dashes that end at the same place, sorted by it. */
function groupsOf(dashes: Dash[], reach: number): Dash[][] {
	const groups: Dash[][] = [];
	for (const dash of [...dashes].sort((one, other) => one.end - other.end)) {
		const group = groups.at(-1);
		if (group && dash.end - (group[0]?.end ?? 0) <= reach) group.push(dash);
		else groups.push([dash]);
	}
	return groups;
}

export interface Dashes {
	emptyCells: Set<Placed>;
	/** The ones that are where amounts of other rows end. */
	amountPlaces: Set<Placed>;
	/** How far minus signs are from their numbers when a scan has them apart, or 0. */
	signGap: number;
}

/** Things by where they are on the page and something else, to find those near without going through all. */
class Places {
	readonly #ends = new Map<string, { least: number; most: number }>();
	readonly #size: number;
	constructor(height: number) {
		this.#size = height || 1;
	}
	#keyOf(column: number, gap: number) {
		return [Math.round(column / this.#size), Math.round(gap / SAME_GAP)] as const;
	}
	add({ column, numberGap, end }: Dash) {
		const key = this.#keyOf(column, numberGap).join();
		const { least, most } = this.#ends.get(key) ?? { least: end, most: end };
		this.#ends.set(key, { least: Math.min(least, end), most: Math.max(most, end) });
	}
	/** Whether another dash is as far from a number of the same column, and farther than `reach` from this one. */
	hasElsewhere({ column, numberGap, end }: Dash, reach: number): boolean {
		const [columnKey, gapKey] = this.#keyOf(column, numberGap);
		return [-1, 0, 1].some((left) =>
			[-1, 0, 1].some((up) => {
				const ends = this.#ends.get([columnKey + left, gapKey + up].join());
				return !!ends && (ends.least < end - reach || ends.most > end + reach);
			}),
		);
	}
}

/** `space` is the widest a space can be. */
export function dashesOf(rows: Placed[][], space: number): Dashes {
	const height = median(
		rows
			.flat()
			.filter(({ text }) => isNumber(text))
			.map((word) => word.height),
	);
	const reach = height * SAME_EDGE;
	const gapBetween = (one: Placed, other: Placed) => (one.of === other.of ? 0 : (other.x - endOf(one)) / (height || 1));
	// The groups of "1 250,00" end where a shorter number's sign does.
	const isWhole = (word: Placed, next?: Placed) => !next || !isFirstGroups(word.text) || !isNextGroup(next.text);
	/** Where numbers end: all of them, and those without a dash beside them. */
	const ends: number[] = [];
	const plainEnds: number[] = [];
	/** Of amounts that have another after them: a sign of the second can't be there, nor less than its own width away. */
	const endsBefore: number[] = [];
	/** Where the longest of the numbers that end at a place starts. */
	const starts = new Map<number, number>();
	const placeOf = (end: number) => Math.round(end / (reach || 1));
	const startOf = (end: number) =>
		Math.min(...[-1, 0, 1].map((step) => starts.get(placeOf(end) + step) ?? Number.POSITIVE_INFINITY));
	for (const row of rows) {
		for (const [index, word] of row.entries()) {
			const next = row[index + 1];
			if (!isNumber(word.text) || !isWhole(word, next)) continue;
			const place = placeOf(endOf(word));
			starts.set(place, Math.min(starts.get(place) ?? Number.POSITIVE_INFINITY, word.x));
			ends.push(endOf(word));
			// "12,50 USD" and "12,50 CR" end where their currency does.
			const isWithNext = !!next && (isClosing(next.text) || isOpening(next.text)) && gapBetween(word, next) <= space;
			if (isWithNext) ends.push(endOf(next));
			const [last, after] = isWithNext ? [next, row[index + 2]] : [word, next];
			if (after && isAmount(word.text) && isNumber(after.text)) endsBefore.push(endOf(last));
			let first = index;
			while (row[first - 1] && !isWhole(row[first - 1] as Placed, row[first])) first--;
			const before = row[first - 1];
			const hasDash = (!!next && isDash(next.text)) || (!!before && isDash(before.text));
			if (!hasDash) plainEnds.push(endOf(word));
		}
	}
	ends.sort((one, other) => one - other);
	plainEnds.sort((one, other) => one - other);
	endsBefore.sort((one, other) => one - other);

	const dashes: Dash[] = [];
	const amountPlaces = new Set<Placed>();
	for (const row of rows) {
		for (const [index, word] of row.entries()) {
			if (!isDash(word.text)) continue;
			const [before, next] = [row[index - 1], row[index + 1]];
			const end = endOf(word);
			// "12,50 -". No column is as narrow as that, unless all of its cells are empty and then nothing tells.
			const gapBefore = before && isNumber(before.text) ? gapBetween(before, word) : Number.POSITIVE_INFINITY;
			const isOfNext = !!next && gapBetween(word, next) < gapBefore * NEARER;
			// Nor can it be an empty cell of a column whose numbers would be over the one before it.
			const isOver = gapBefore <= 2 * space && !!before && startOf(end) < endOf(before) - reach;
			if ((gapBefore <= space || isOver) && !isOfNext) continue;
			if (hasNear(ends, end, reach, 2) || hasNear(endsBefore, end, 2 * reach, 1)) amountPlaces.add(word);
			else if (next) {
				let last = isOpening(next.text) ? index + 2 : index + 1;
				const number = row[last];
				if (!number || !isNumber(number.text)) continue;
				while (row[last + 1] && !isWhole(row[last] as Placed, row[last + 1])) last++;
				const [gap, numberGap] = [gapBetween(word, next), gapBetween(word, number)];
				dashes.push({ word, end, column: endOf(row[last] ?? number), gap, numberGap });
			}
		}
	}
	const emptyCells = new Set(amountPlaces);
	const places = new Places(height);
	for (const dash of dashes) places.add(dash);
	for (const group of groupsOf(dashes, 2 * reach)) {
		const [first] = group;
		if (!first || group.length < 2) continue;
		const isSameGap = group.every(({ numberGap }) => Math.abs(numberGap - first.numberGap) <= 2 * SAME_GAP);
		// All before numbers as long: signs if a space is all there is, or if others in the column are as far from numbers
		// of another length.
		// As many numbers of the column have none: then it says something of those that do. A few balances don't.
		const enoughPlain = Math.max(ENOUGH_PLAIN, group.length);
		const isSpace = first.gap <= space && hasNear(plainEnds, first.column, reach, enoughPlain);
		const isSign = isSameGap && (isSpace || places.hasElsewhere(first, 2 * reach));
		if (!isSign) for (const { word } of group) emptyCells.add(word);
	}
	const gaps = dashes.filter(({ word }) => word.of.source === "ocr" && !emptyCells.has(word)).map(({ gap }) => gap);
	const usual = median(gaps);
	const alike = gaps.filter((gap) => Math.abs(gap - usual) <= SAME_GAP);
	const areSigns = gaps.length >= ENOUGH_SIGNS && usual <= FARTHEST_SIGN && alike.length >= gaps.length * MOST;
	return { emptyCells, amountPlaces, signGap: areSigns ? usual + SAME_GAP : 0 };
}
