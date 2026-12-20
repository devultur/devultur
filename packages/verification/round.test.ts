import { beforeEach, expect, it, vi } from "vitest";
import { audit, features } from "./catalog";
import { execute } from "./execute";
import { reviewScope, verifyRound } from "./round";
import { git, type Result, revision, save } from "./workspace";

vi.mock("node:fs", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:fs")>()),
	writeFileSync: vi.fn(),
}));
vi.mock("./workspace", async (importOriginal) => ({
	...(await importOriginal<typeof import("./workspace")>()),
	git: vi.fn(),
	revision: vi.fn(),
	save: vi.fn(),
}));
vi.mock("./execute", () => ({ execute: vi.fn() }));
vi.mock("./session", () => ({ session: vi.fn(async ({ engine }) => ({ engine, status: "pass" })) }));
vi.mock("./catalog", async (importOriginal) => {
	const catalog = await importOriginal<typeof import("./catalog")>();
	return { ...catalog, audit: vi.fn(() => ({ status: "pass", features: catalog.features.length, errors: [] })) };
});

const input = { number: 28, base: "base", head: "review", seed: 123 };
const version = { source: "hash", commit: "runner", dirty: false };

function observations() {
	const results: Result[] = [];
	for (const feature of features) {
		for (const check of feature.checks) {
			for (const engine of check === "oracle" ? ["vitest" as const] : feature.engines) {
				results.push({
					feature: feature.id,
					engine,
					check,
					status: "pass",
					values: check === "sweep" ? [{ details: { count: 915 } }] : undefined,
				});
			}
		}
		for (const edit of feature.mutations) {
			results.push({
				feature: feature.id,
				engine: edit.check === "oracle" ? "vitest" : "chromium",
				mutation: edit.id,
				check: edit.check,
				status: "pass",
			});
		}
	}
	return results;
}

beforeEach(async () => {
	vi.clearAllMocks();
	const fs = await import("node:fs");
	vi.mocked(fs.writeFileSync).mockImplementation(() => {});
	vi.mocked(git).mockImplementation((command, ...args) => {
		if (command === "rev-parse") return args.at(-1)!.split("^")[0]!;
		if (command === "merge-base") return "base";
		if (command === "ls-tree") return "";
		if (command === "diff" && args.includes("review"))
			return args.includes("HEAD") ? "" : "packages/react/src/parts/transcript.tsx\0";
		throw Error("Unexpected git command");
	});
	vi.mocked(revision).mockReturnValue(version);
	vi.mocked(execute).mockImplementation(async (options) => ({
		...options,
		...version,
		run: "a".repeat(20),
		status: "pass",
		results: observations(),
	}));
});

it("runs the full campaign even if the review diff selects just one feature", async () => {
	const result = await verifyRound(input);
	expect(result.round.plan.features).toEqual(["transcript.panel"]);
	expect(result.round.head).toBe("review");
	expect(result.commit).toBe("runner");
	expect(result.status).toBe("pass");
	expect(execute).toHaveBeenCalledWith(
		expect.objectContaining({
			profile: "deep",
			challenge: true,
			engines: ["chromium", "firefox", "webkit"],
			seed: 123,
			selection: expect.objectContaining({ features: features.map((feature) => feature.id) }),
		}),
		undefined,
	);
	expect(save).toHaveBeenCalledWith(result.run, expect.objectContaining({ round: result.round }));
});
it("blocks a dirty checkout before execution", async () => {
	vi.mocked(revision).mockReturnValue({ ...version, dirty: true });
	expect((await verifyRound(input)).status).toBe("blocked");
	expect(execute).not.toHaveBeenCalled();
});
it("saves audit failures without launching a campaign", async () => {
	vi.mocked(audit).mockReturnValueOnce({
		status: "fail",
		errors: ["missing anchor"],
		features: 1,
		checks: 1,
		fixtures: 1,
		mutations: 1,
	});
	const report = await verifyRound(input);
	expect(report.status).toBe("fail");
	expect(report.results[0]?.reason).toBe("missing anchor");
	expect(execute).not.toHaveBeenCalled();
	expect(save).toHaveBeenCalledOnce();
});
it("keeps blocked playback in the report even if all the other checks pass", async () => {
	const results = observations();
	const blocked = results.find((result) => result.engine === "webkit")!;
	blocked.status = "blocked";
	blocked.reason = "Video unavailable";
	vi.mocked(execute).mockImplementationOnce(async (options) => ({
		...options,
		...version,
		run: "a".repeat(20),
		status: "partial",
		results,
	}));
	const report = await verifyRound(input);
	expect(report.status).toBe("partial");
	expect(vi.mocked((await import("node:fs")).writeFileSync).mock.calls.at(-1)?.[1]).toContain("Video unavailable");
});
it("rejects a stale verification branch", async () => {
	vi.mocked(git).mockReturnValue("packages/react/src/index.ts");
	await expect(verifyRound(input)).rejects.toThrow("Reviewed packages differ");
	expect(execute).not.toHaveBeenCalled();
});
it.each([true, false])("excludes verifier drift only for an earlier layer without it (present: %s)", (hasToolkit) => {
	vi.mocked(git).mockImplementation((command, ...args) => {
		if (command === "rev-parse") return args.at(-1)!.split("^")[0]!;
		if (command === "merge-base") return "base";
		if (command === "ls-tree") return hasToolkit ? "packages/verification\0" : "";
		if (command === "diff" && args.includes("HEAD") && !args.some((arg) => arg.includes("exclude")))
			return "packages/verification/runner.ts\0";
		return "";
	});
	if (hasToolkit) expect(() => reviewScope("base", "review")).toThrow("packages/verification/runner.ts");
	else expect(reviewScope("base", "review").head).toBe("review");
});

it.each(["head", "base"] as const)("preserves the failed assertion when the %s ref disappears", async (ref) => {
	const failed: Result = {
		feature: "player.focus",
		check: "focus",
		engine: "firefox",
		status: "fail",
		assertion: "press",
		values: [{ active: "video" }],
	};
	const initial = vi.mocked(git).getMockImplementation()!;
	vi.mocked(execute).mockImplementationOnce(async (options) => {
		vi.mocked(git).mockImplementation((command, ...args) => {
			if (command === "rev-parse" && args.includes(`${input[ref]}^{commit}`)) throw Error("missing revision");
			return initial(command, ...args);
		});
		return { ...options, ...version, run: "a".repeat(20), status: "fail", results: [failed] };
	});
	const report = await verifyRound(input);
	expect(report.status).toBe("fail");
	expect(report.results).toContainEqual(failed);
	expect(report.results).toContainEqual(
		expect.objectContaining({ check: "refs", status: "fail", reason: expect.stringContaining(ref) }),
	);
	expect(save).toHaveBeenCalledWith(report.run, expect.objectContaining({ results: report.results }));
});
it("invalidates results if the revision changes", async () => {
	vi.mocked(revision)
		.mockReturnValueOnce(version)
		.mockReturnValue({ ...version, commit: "other" });
	expect((await verifyRound(input)).status).toBe("fail");
});
it.each(["oracle", "browser", "mutation"])("detects a missing %s even when all remaining checks pass", async (kind) => {
	const results = observations().filter((result) =>
		kind === "oracle" ? result.check !== "oracle" : kind === "browser" ? result.engine !== "webkit" : !result.mutation,
	);
	vi.mocked(execute).mockImplementationOnce(async (options) => ({
		...options,
		...version,
		run: "a".repeat(20),
		status: "pass",
		results,
	}));
	const report = await verifyRound(input);
	expect(report.status).toBe("partial");
	expect(report.results.at(-1)?.check).toBe("coverage");
});
