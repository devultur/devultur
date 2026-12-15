import { oracleProperty, pass, violation } from "@tanstack/oracles";
import fc from "fast-check";
import { expect, it, vi } from "vitest";
import { drive } from "./driver";
import { expected, type Layout, layout } from "./layout";
import { budgets } from "./settings";

vi.stubGlobal("getComputedStyle", (element: { paddingTop: string }) => ({ paddingTop: element.paddingTop }));
const sample: Layout = {
	height: 360.75,
	bar: 76.40625,
	float: 24,
	padding: 4,
	inset: 6.40625,
	border: 7,
	hasDrawer: true,
	hasRail: true,
	hasTitle: true,
	hasWrapper: true,
	order: [0, 1, 2, 3, 4, 5, 6],
	rows: [{ height: 36.40625, padding: 8, gap: 0 }],
};
// Reduced seed 42 counterexample. A single forward traversal reports 70px instead of 95px.
const topFirst: Layout = {
	height: 240,
	float: 0,
	bar: 44,
	padding: 0,
	inset: 0,
	border: 0,
	hasWrapper: true,
	hasRail: false,
	hasDrawer: false,
	hasTitle: false,
	rows: [
		{ height: 26, padding: 0, gap: 0 },
		{ height: 26, padding: 0, gap: -1 },
	],
	order: [2, 1, 0, 3, 4, 5, 6],
};
it("reserves all 95px for every registration order of the reduced stack", () => {
	expect(expected(topFirst)).toBe(95);
	for (const order of [
		[0, 1, 2],
		[0, 2, 1],
		[1, 0, 2],
		[1, 2, 0],
		[2, 0, 1],
		[2, 1, 0],
	]) {
		expect(drive({ ...topFirst, order: [...order, 3, 4, 5, 6] })).toBe(95);
	}
});

const id = "player.reach";
// A multi-segment path selects a suffix of the last shrink stream. Stop at the requested
// history so a passing replay doesn't continue through its siblings. Each index is zero-based.
const steps = process.env.ORACLE_PROPERTY === id ? process.env.ORACLE_PATH?.split(":").slice(1) : undefined;
const replayLimit = steps?.reduce((count, index) => count + Number(index) + 1, 0);
oracleProperty({
	id,
	law: {
		statement: "The lowest bar and contiguous rows in its wrapper reserve space up to their first padded edge.",
		authority: "Video player parts guide, controls reach",
		limits: "One positioned wrapper with integral border. True gaps are zero, overlaps or at least 8px. No transforms.",
	},
	histories: {
		arbitrary: replayLimit ? fc.limitShrink(layout, replayLimit) : layout,
		fixedSeeds: [42],
		runs: budgets[process.env.MEDIA_PROFILE as keyof typeof budgets] ?? budgets.quick,
		fixed: [
			{ name: "floating with rail", history: sample },
			{ name: "separate siblings", history: { ...sample, hasWrapper: false } },
			{ name: "top row registered before the middle row", history: topFirst },
		],
	},
	model: expected,
	driver: (input, observe) => observe("reach", drive(input)),
	check: (_, trace, expected) => {
		const actual = trace[0]?.value as number;
		// Root height, wrapper offset and local top can each lose half a pixel.
		if (Math.abs(actual - expected) <= 1.5) return pass;
		return violation("reach", "Outside the 1.5 CSS pixel rounding budget", id, { actual, expected });
	},
	calibrations: [
		{
			name: "missing floating gap",
			history: { fixed: "floating with rail" },
			law: id,
			corrupt: (trace) => [{ checkpoint: "reach", value: Number(trace[0]?.value) - 24 }],
		},
	],
});
