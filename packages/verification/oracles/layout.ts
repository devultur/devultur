import fc from "fast-check";

const pixels = (low: number, high: number) =>
	fc.integer({ min: low * 64, max: high * 64 }).map(
		(value) => value / 64,
		(value) => Number(value) * 64,
	);
const maxRows = 3;
// Reserve slots for the bar, rail, drawer, title and every possible row. A fixed permutation
// size keeps histories shrinkable as the number of rows and optional groups changes.
const indices = Array.from({ length: 4 + maxRows }, (_, index) => index);
export const layout = fc.record({
	height: pixels(240, 680),
	float: pixels(0, 44),
	bar: pixels(44, 88),
	padding: pixels(0, 24),
	inset: pixels(0, 22),
	border: fc.integer({ min: 0, max: 10 }),
	hasWrapper: fc.boolean(),
	hasRail: fc.boolean(),
	hasDrawer: fc.boolean(),
	hasTitle: fc.boolean(),
	rows: fc.array(
		fc.record({
			height: pixels(26, 52),
			padding: pixels(0, 16),
			gap: fc.oneof(fc.constant(0), pixels(-12, -1), pixels(8, 20)),
		}),
		{ maxLength: maxRows },
	),
	order: fc.shuffledSubarray(indices, { minLength: indices.length, maxLength: indices.length }),
});
export type Layout = typeof layout extends fc.Arbitrary<infer Input> ? Input : never;
export type Group = { top: number; height: number; padding: number; container: string };
export function boxesOf(input: Layout) {
	const { height, float, bar, padding, hasWrapper } = input;
	const groups: Group[] = [];
	if (input.hasRail) groups.push({ top: 0, height, padding: 0, container: "rail" });
	if (input.hasTitle) groups.push({ top: 8, height: 40, padding: 4, container: "title" });
	let top = height - float - bar;
	groups.push({ top, height: bar, padding, container: hasWrapper ? "stack" : "bar" });
	for (const [index, row] of input.rows.entries()) {
		top -= row.height + row.gap;
		groups.push({ top, height: row.height, padding: row.padding, container: hasWrapper ? "stack" : `row${index}` });
	}
	if (input.hasDrawer) groups.push({ top: height, height: 55, padding: 8, container: "drawer" });
	return groups;
}

// Merge the true intervals in each wrapper, independently of document order and offset rounding.
export function expected(input: Layout) {
	const groups = boxesOf(input).filter((group) => group.top < input.height && group.top > 0);
	const anchor = groups.sort((left, right) => right.top + right.height - (left.top + left.height))[0]!;
	// A wrapped row can extend past the top of a short player.
	const intervals = boxesOf(input)
		.filter((group) => group.container === anchor.container)
		.sort((left, right) => left.top - right.top);
	let bottom = -Infinity,
		edge = Infinity;
	for (const group of intervals) {
		if (group.top > bottom) edge = Infinity;
		bottom = Math.max(bottom, group.top + group.height);
		edge = Math.min(edge, group.top + group.padding);
	}
	return input.height - edge;
}
