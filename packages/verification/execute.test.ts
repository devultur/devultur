import { afterEach, expect, it, vi } from "vitest";
import { markdown } from "./evidence";
import { execute } from "./execute";
import * as workspace from "./workspace";

afterEach(() => vi.restoreAllMocks());

it.each([
	{ mutation: "skip-parent-border", status: "fail" },
	{ mutation: undefined, status: "partial" },
])("retains the replay and reports $status when the final source read fails", async ({ mutation, status }) => {
	const start = workspace.revision();
	const read = vi
		.spyOn(workspace, "revision")
		.mockReturnValueOnce(start)
		.mockImplementationOnce(() => {
			throw Error("EACCES: fixtures.ts");
		});
	const save = vi.spyOn(workspace, "save").mockImplementation(() => {});
	const report = await execute({
		command: "oracles",
		challenge: false,
		engines: [],
		profile: "quick",
		seed: 42,
		selection: { features: ["player.reach"], files: [], fallback: [] },
		path: "2:0:0:0:0:0:3:3:3",
		mutation,
	});
	expect(read).toHaveBeenCalledTimes(2);
	expect(report.run).toMatch(/^[a-f0-9]{20}$/);
	expect(report.status).toBe(status);
	expect(report.results[0]).toMatchObject({
		check: "oracle",
		status: mutation ? "fail" : "pass",
		values: { runsPerSeed: 1 },
	});
	if (mutation) expect(report.results[0]).toMatchObject({ assertion: "reach", values: { expected: 44, actual: 46 } });
	expect(report.results[1]).toMatchObject({
		feature: "workspace",
		check: "source",
		status: "blocked",
		reason: expect.stringContaining("EACCES"),
	});
	expect(save).toHaveBeenCalledWith(report.run, report);
	expect(markdown(report)).toContain("EACCES");
}, 30000);
