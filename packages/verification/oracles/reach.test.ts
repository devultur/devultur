import { oracleProperty, pass, violation } from "@tanstack/oracles";
import { vi } from "vitest";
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
	rows: [{ height: 36.40625, padding: 8, gap: 0 }],
};
const id = "player.reach";
oracleProperty({
	id,
	law: {
		statement: "The lowest bar and contiguous rows in its wrapper reserve space up to their first padded edge.",
		authority: "Video player parts guide, controls reach",
		limits: "One positioned wrapper with integral border. True gaps are zero, overlaps or at least 8px. No transforms.",
	},
	histories: {
		arbitrary: layout,
		fixedSeeds: [42],
		runs: budgets[process.env.MEDIA_PROFILE as keyof typeof budgets] ?? budgets.quick,
		fixed: [
			{ name: "floating with rail", history: sample },
			{ name: "separate siblings", history: { ...sample, hasWrapper: false } },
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
