import { expect, it } from "vitest";
import { markdown, type Report } from "./evidence";

const replay: Report = {
	run: "example",
	commit: "abc123",
	source: "123abc",
	dirty: false,
	status: "fail",
	profile: "quick",
	seed: 42,
	path: "2:0",
	mutation: "skip-parent-border",
	results: [
		{
			engine: "vitest",
			feature: "player.reach",
			check: "oracle",
			mutation: "skip-parent-border",
			status: "fail",
			reason: "Reach outside tolerance",
			values: { seeds: [42], runsPerSeed: 50 },
		},
	],
};

it("reports a failed replay without claiming a challenge or a whole campaign", () => {
	const evidence = markdown(replay);
	expect(evidence).toContain("player.reach — vitest fail");
	expect(evidence).toContain("mutation skip-parent-border, seed 42, shrink path 2:0");
	expect(evidence).not.toContain("Mutations caught");
	expect(evidence).not.toContain("cases per seed");
});
it("does not credit a passing replay as a mutation caught", () => {
	const evidence = markdown({
		...replay,
		status: "pass",
		results: replay.results.map((result) => ({ ...result, status: "pass" })),
	});
	expect(evidence).not.toContain("Mutations caught");
});

it("distinguishes a blocked challenge from an omitted challenge", () => {
	const report = {
		...replay,
		mutation: undefined,
		path: undefined,
		status: "blocked" as const,
		challenge: true,
		results: [],
	};
	expect(markdown(report)).toContain("Mutation challenges were requested but did not run");
	expect(markdown({ ...report, challenge: false })).toContain("Mutation challenges were not requested");
});
