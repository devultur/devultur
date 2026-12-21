import { afterEach, expect, it, vi } from "vitest";
import { execute } from "../execute";
import * as runner from "../runner";
import { type Result, save } from "../workspace";
import { oracle } from "./run";
import { generated, requiredTests } from "./settings";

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
			if (failure.stage === "cleanup") throw Error("EBUSY");
		},
	};
});
vi.mock("node:child_process", async (importOriginal) => {
	const { writeFileSync } = await import("node:fs");
	const { EventEmitter } = await import("node:events");
	return {
		...(await importOriginal<typeof import("node:child_process")>()),
		spawn(_command: string, _args: string[], options: { env: { MEDIA_REPORT: string; MEDIA_CLEANUP: string } }) {
			const assertions = requiredTests.map((fullName) => ({ fullName, status: "passed" }));
			const violation = failure.stage === "timeout" || failure.stage === "violation";
			const failed = {
				fullName: generated,
				status: "failed",
				failures: [
					{
						message: 'seed: 42, path: "0"\nCounterexample: [1]',
						diagnostic: "Reach outside tolerance",
						reach: { actual: 46, expected: 44 },
					},
				],
			};
			writeFileSync(
				options.env.MEDIA_REPORT,
				JSON.stringify({ success: !violation, issues: [], assertions: violation ? [failed] : assertions }),
			);
			if (failure.stage !== "missing")
				writeFileSync(options.env.MEDIA_CLEANUP, failure.stage === "malformed" ? "{" : "[]");
			const signals = new EventEmitter();
			const child = Object.assign(signals, { kill: () => signals.emit("close", 1) });
			if (failure.stage === "timeout") return child;
			queueMicrotask(() => child.emit("close", violation ? 1 : 0));
			return child;
		},
	};
});

afterEach(() => vi.restoreAllMocks());

it.each([
	"missing",
	"malformed",
])("blocks an otherwise successful run with a %s worker cleanup record", async (stage) => {
	failure.stage = stage;
	const [result] = await oracle({ profile: "quick", seed: 42 });
	expect(result).toMatchObject({
		status: "blocked",
		reason: expect.stringContaining("worker cleanup"),
		values: { passed: requiredTests.length },
	});
});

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
			expect.objectContaining({
				check: "oracle",
				status: "pass",
				values: expect.objectContaining({ passed: requiredTests.length }),
			}),
		);
	expect(save).toHaveBeenCalledWith(report.run, expect.objectContaining({ status: "fail", results: report.results }));
});

it.each(["timeout", "violation"])("only credits an oracle violation before the deadline (%s)", async (stage) => {
	failure.stage = stage;
	vi.useFakeTimers();
	try {
		const campaign = oracle(
			{ profile: "quick", seed: 42 },
			{ id: "late", check: "oracle", assertion: "reach", file: "sample.ts", find: "before", replace: "after" },
		);
		await vi.advanceTimersByTimeAsync(60000);
		const [result] = await campaign;
		if (stage === "violation") {
			expect(result).toMatchObject({ status: "fail", assertion: "reach" });
			return;
		}
		expect(result).toMatchObject({ status: "blocked", reason: "Vitest timed out after 60s" });
		expect(result.assertion).toBeUndefined();
	} finally {
		vi.useRealTimers();
	}
});
