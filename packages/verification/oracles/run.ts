import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { cleanup } from "../cleanup";
import type { Mutation } from "../mutation";
import { directory, message, type Profile, type Result } from "../workspace";
import { budgets } from "./settings";

type Assertion = {
	fullName: string;
	status: string;
	failureMessages: string[];
	meta?: { reach?: { expected: number; actual: number } };
};
type Report = { success: boolean; testResults: { assertionResults: Assertion[] }[] };
export interface Campaign {
	profile: Profile;
	seed: number;
	path?: string;
}
function witness(text: string, profile: Profile, mutation?: Mutation) {
	const match = /seed: (-?\d+), path: "([\d:]+)"/.exec(text);
	const example = /^Counterexample: (.*)$/m.exec(text)?.[1];
	if (!match || !example) return;
	const [, seed, path] = match;
	return {
		seed: Number(seed),
		path,
		example,
		replay: `pnpm verify:media oracles --profile ${profile} --seed=${seed} --path ${path}${mutation ? ` --mutation ${mutation.id}` : ""}`,
	};
}
const base = { feature: "player.reach", check: "oracle", engine: "vitest" as const };

function replayCount(file: string, seed: number, path: string, failed: boolean) {
	if (!existsSync(file)) return 0;
	const lines = readFileSync(file, "utf8").trim().split("\n");
	if (lines.length !== 1 || !lines[0]) return 0;
	const witness = z.object({
		property: z.literal(base.feature),
		file: z.literal(join(directory, "oracles/reach.test.ts")),
		seed: z.literal(seed),
		path: z.literal(path),
		numRuns: z.literal(1),
		failed: z.literal(failed),
	});
	return witness.safeParse(JSON.parse(lines[0])).success ? 1 : 0;
}

export async function oracle(campaign: Campaign, mutation?: Mutation): Promise<[Result, ...Result[]]> {
	const issues: Result[] = [];
	let cacheDir: string | undefined;
	let result: Result;
	try {
		cacheDir = mkdtempSync(join(tmpdir(), "media-oracle-"));
		result = runCampaign(cacheDir, campaign, mutation);
	} catch (error) {
		result = { ...base, status: "blocked", reason: message(error) };
	} finally {
		const directoryToRemove = cacheDir;
		if (directoryToRemove)
			await cleanup(
				"vitest",
				"oracle cache",
				() => rmSync(directoryToRemove, { recursive: true, force: true }),
				issues,
			);
	}
	return [{ ...result, mutation: mutation?.id }, ...issues];
}

function runCampaign(cacheDir: string, campaign: Campaign, mutation?: Mutation): Result {
	const { profile, seed, path } = campaign;
	const output = join(cacheDir, "result.json");
	const replayFile = join(cacheDir, "replay.jsonl");
	const env = Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !name.startsWith("ORACLE_") && !name.startsWith("MEDIA_")),
	);
	const args = [
		"run",
		"--config",
		"oracles/challenge.config.ts",
		`--reporter=${join(directory, "oracles/measurements.ts")}`,
		"--reporter=json",
		"--outputFile.json",
		output,
	];
	if (mutation || path) args.push("-t", "random seed: generated");
	const run = spawnSync(process.execPath, [join(directory, "node_modules/vitest/vitest.mjs"), ...args], {
		cwd: directory,
		encoding: "utf8",
		timeout: 60000,
		maxBuffer: 16 * 1024 * 1024,
		env: {
			...env,
			FORCE_COLOR: "0",
			MEDIA_CACHE: cacheDir,
			MEDIA_EDIT: JSON.stringify(mutation),
			MEDIA_PROFILE: profile,
			ORACLE_SEED: String(seed),
			...(path
				? {
						ORACLE_PATH: path,
						ORACLE_PROPERTY: base.feature,
						ORACLE_UNIT: "random seed: generated",
						ORACLE_REPLAY_WITNESS: replayFile,
					}
				: {}),
		},
	});
	if (!existsSync(output)) return { ...base, status: "blocked", reason: run.error?.message ?? "Missing Vitest report" };
	const report: Report = JSON.parse(readFileSync(output, "utf8"));
	const assertions = report.testResults.flatMap((test) => test.assertionResults);
	const failed = assertions.filter((test) => test.status === "failed");
	const passed = assertions.filter((test) => test.status === "passed");
	const messages = failed.flatMap((test) => test.failureMessages).join("\n");
	const failure = failed.find((test) => test.meta?.reach) ?? failed[0];
	const example = failure && witness(failure.failureMessages.join("\n"), profile, mutation);
	const measurements = failure?.meta?.reach;
	const values = {
		seeds: mutation || path ? [seed] : [42, seed],
		runsPerSeed: path ? replayCount(replayFile, seed, path, failed.length > 0) : budgets[profile],
		passed: passed.length,
		...measurements,
		example,
	};
	if (path && values.runsPerSeed !== 1)
		return { ...base, status: "blocked", reason: "Replay did not confirm exactly one matching history", values };
	if (failed.length) {
		const isViolation = run.status === 1 && failed.length === 1 && !!measurements && !!example;
		return {
			...base,
			status: "fail",
			assertion: isViolation ? "reach" : undefined,
			reason: isViolation ? "Reach outside tolerance" : messages.slice(0, 500),
			values,
		};
	}
	const expected =
		mutation || path
			? ["random seed: generated"]
			: ["fixed seed 42: generated", "random seed: generated", "calibration:", "fixed history:", "determinism:"];
	if (
		!report.success ||
		run.status !== 0 ||
		!expected.every((name) => passed.some((test) => test.fullName.includes(name)))
	)
		return { ...base, status: "blocked", reason: "Vitest campaign incomplete", values };
	return { ...base, status: "pass", values };
}
