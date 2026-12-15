import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import * as catalog from "../catalog";
import { markdown } from "../evidence";
import { execute } from "../execute";
import { apply } from "../mutation";
import * as workspace from "../workspace";

afterEach(() => vi.restoreAllMocks());

it("keeps measurements but gives no mutation credit for suite, unhandled or driver errors", async () => {
	const feature = catalog.describe("player.reach");
	const border = feature.mutations.find((edit) => edit.id === "skip-parent-border")!;
	const find = readFileSync(join(workspace.root, border.file), "utf8");
	const mutant = apply(find, border);
	const crash = find.replace(border.find, 'throw Error("DRIVER_CRASH_UNIQUE");');
	const mutations = [
		{
			...border,
			find,
			id: "teardown",
			replace: `${mutant}\nimport { afterAll } from "vitest"; afterAll(() => { throw Error("TEARDOWN_FAILED") });`,
		},
		{ ...border, find, id: "rejection", replace: `${mutant}\nPromise.reject(Error("UNHANDLED_REJECTION"));` },
		{ ...border, find, id: "driver", replace: crash },
		{ ...border, find, id: "both", replace: `${crash}\nPromise.reject(Error("SECONDARY_ERROR"));` },
	];
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations });
	const save = vi.spyOn(workspace, "save").mockImplementation(() => {});
	const report = await execute({
		command: "oracles",
		challenge: true,
		engines: [],
		profile: "quick",
		seed: 123,
		selection: { features: [feature.id], files: [], fallback: [] },
	});
	expect(report.status).toBe("partial");
	expect(report.results.map((result) => result.status)).toEqual(["pass", "blocked", "blocked", "blocked", "blocked"]);
	for (const result of report.results.slice(1, 3)) expect(result.values).toMatchObject({ expected: 44, actual: 46 });
	expect(save).toHaveBeenCalledWith(report.run, report);
	const evidence = markdown(report);
	expect(evidence).toContain("Mutations caught **0/4**");
	expect(report.results[3]?.reason).toContain("DRIVER_CRASH_UNIQUE");
	expect(report.results[4]?.reason).toContain("DRIVER_CRASH_UNIQUE");
	for (const cause of ["TEARDOWN_FAILED", "UNHANDLED_REJECTION", "DRIVER_CRASH_UNIQUE", "SECONDARY_ERROR"]) {
		expect(JSON.stringify(report)).toContain(cause);
		expect(evidence).toContain(cause);
	}
}, 30000);
