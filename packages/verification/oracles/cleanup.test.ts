import { afterEach, expect, it, vi } from "vitest";
import { execute } from "../execute";
import * as runner from "../runner";
import { type Result, save } from "../workspace";

const failure = vi.hoisted(() => ({ stage: "cleanup" }));
vi.mock("../workspace", async (importOriginal) => ({
	...(await importOriginal<typeof import("../workspace")>()),
	save: vi.fn(),
}));
vi.mock("node:fs", async (importOriginal) => {
	const fs = await importOriginal<typeof import("node:fs")>();
	return {
		...fs,
		mkdtempSync(prefix: string) {
			if (failure.stage === "setup") throw Error("ENOSPC");
			return fs.mkdtempSync(prefix);
		},
		rmSync(path: string, options: Parameters<typeof fs.rmSync>[1]) {
			fs.rmSync(path, options);
			throw Error("EBUSY");
		},
	};
});
vi.mock("node:child_process", async (importOriginal) => {
	const { writeFileSync } = await import("node:fs");
	return {
		...(await importOriginal<typeof import("node:child_process")>()),
		spawnSync(_command: string, args: string[]) {
			const output = args[args.indexOf("--outputFile.json") + 1]!;
			const assertionResults = [
				"fixed seed 42: generated",
				"random seed: generated",
				"calibration:",
				"fixed history:",
				"determinism:",
			].map((fullName) => ({ fullName, status: "passed" }));
			writeFileSync(output, JSON.stringify({ success: true, testResults: [{ assertionResults }] }));
			return { status: 0, stdout: "", stderr: "" };
		},
	};
});

afterEach(() => vi.restoreAllMocks());

it.each([
	"cleanup",
	"setup",
])("keeps earlier browser failures in saved evidence when oracle %s fails", async (stage) => {
	failure.stage = stage;
	const failed: Result = {
		feature: "player.reach",
		check: "geometry",
		engine: "chromium",
		status: "fail",
		assertion: "bounds",
		values: [{ width: 0 }],
	};
	vi.spyOn(runner, "runBrowser").mockResolvedValue([failed]);
	const report = await execute({
		command: "run",
		challenge: false,
		engines: ["chromium"],
		profile: "quick",
		seed: 123,
		selection: { features: ["player.reach"], files: [], fallback: [] },
	});
	expect(report.status).toBe("fail");
	expect(report.results).toContainEqual(failed);
	expect(report.results).toContainEqual(
		expect.objectContaining({
			check: stage === "setup" ? "oracle" : "cleanup",
			engine: "vitest",
			status: "blocked",
			reason: expect.stringContaining(stage === "setup" ? "ENOSPC" : "EBUSY"),
		}),
	);
	if (stage === "cleanup")
		expect(report.results).toContainEqual(
			expect.objectContaining({ check: "oracle", status: "pass", values: expect.objectContaining({ passed: 5 }) }),
		);
	expect(save).toHaveBeenCalledWith(report.run, expect.objectContaining({ status: "fail", results: report.results }));
});
