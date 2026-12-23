// What a lone dash is: the minus sign of the number after it, or what an empty cell has. A sign goes along with its
// number, farther left the longer it is, while an empty cell's dash is always where its column says.
import { isDash, isFirstGroups, isNextGroup, isNumber } from "./pdf-table-numbers";
import { endOf, type Placed } from "./pdf-table-pieces";
import { median } from "./pdf-tilt";

// In heights of the text.
const FARTHEST_SIGN = 1.7;
const SAME_GAP = 0.25;
const SAME_EDGE = 0.3;
const ENOUGH_SIGNS = 3;
const MOST = 0.75;

interface Dash {
	word: Placed;
	end: number;
	/** Where the number after it ends. */
	column: number;
	/** To that number. 0 when they're in one text, as "- 12,50" is. */
	gap: number;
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
	/** How far minus signs are from their numbers when a scan has them apart, or 0. */
	signGap: number;
}

/** `space` is the widest a space can be. */
export function dashesOf(rows: Placed[][], space: number): Dashes {
	const numbers = rows.flat().filter(({ text }) => isNumber(text));
	const height = median(numbers.map((word) => word.height));
	// The groups of "1 250,00" end where a shorter number's sign does.
	const isWhole = (word: Placed, next?: Placed) => !next || !isFirstGroups(word.text) || !isNextGroup(next.text);
	const ends = rows
		.flatMap((row) => row.filter((word, index) => isNumber(word.text) && isWhole(word, row[index + 1])).map(endOf))
		.sort((one, other) => one - other);
	const dashes: Dash[] = [];
	const emptyCells = new Set<Placed>();
	for (const row of rows) {
		for (const [index, word] of row.entries()) {
			if (!isDash(word.text)) continue;
			const next = row[index + 1];
			const end = endOf(word);
			if (hasNear(ends, end, height * SAME_EDGE, 2)) emptyCells.add(word);
			else if (next && isNumber(next.text)) {
				let last = index + 1;
				while (row[last + 1] && !isWhole(row[last] as Placed, row[last + 1])) last++;
				const column = endOf(row[last] ?? next);
				dashes.push({ word, end, column, gap: next.of === word.of ? 0 : (next.x - end) / height });
			}
		}
	}
	for (const group of groupsOf(dashes, 2 * height * SAME_EDGE)) {
		const [first] = group;
		if (!first || group.length < 2) continue;
		const isSameGap = group.every(({ gap }) => Math.abs(gap - first.gap) <= 2 * SAME_GAP);
		// All before numbers as long: signs if a space is all there is, or if others in the column are as far from numbers
		// of another length.
		const isSign =
			isSameGap &&
			(first.gap <= space ||
				dashes.some(({ column, end, gap }) => {
					const isElsewhere = Math.abs(end - first.end) > 2 * height * SAME_EDGE;
					return isElsewhere && Math.abs(column - first.column) <= height && Math.abs(gap - first.gap) <= SAME_GAP;
				}));
		if (!isSign) for (const { word } of group) emptyCells.add(word);
	}
	const gaps = dashes.filter(({ word }) => word.of.source === "ocr" && !emptyCells.has(word)).map(({ gap }) => gap);
	const usual = median(gaps);
	const alike = gaps.filter((gap) => Math.abs(gap - usual) <= SAME_GAP);
	const areSigns = gaps.length >= ENOUGH_SIGNS && usual <= FARTHEST_SIGN && alike.length >= gaps.length * MOST;
	return { emptyCells, signGap: areSigns ? usual + SAME_GAP : 0 };
}
