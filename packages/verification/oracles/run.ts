import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { cleanup } from "../cleanup";
import type { Mutation } from "../mutation";
import { directory, message, type Profile, type Result } from "../workspace";
import type { OracleReport } from "./measurements";
import { budgets, generated, requiredTests } from "./settings";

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
		result = await runCampaign(cacheDir, campaign, mutation);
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

function cleanupIssues(file: string) {
	try {
		return z.array(z.string()).parse(JSON.parse(readFileSync(file, "utf8")));
	} catch {
		return ["Vitest did not confirm worker cleanup"];
	}
}

async function runCampaign(cacheDir: string, campaign: Campaign, mutation?: Mutation): Promise<Result> {
	const { profile, seed, path } = campaign;
	const output = join(cacheDir, "result.json");
	const cleanupFile = join(cacheDir, "cleanup.json");
	const replayFile = join(cacheDir, "replay.jsonl");
	const env = Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !name.startsWith("ORACLE_") && !name.startsWith("MEDIA_")),
	);
	const args = [
		"run",
		"--config",
		"oracles/challenge.config.ts",
		`--reporter=${join(directory, "oracles/measurements.ts")}`,
	];
	if (mutation || path) args.push("-t", "random seed: generated");
	const child = spawn(process.execPath, [join(directory, "node_modules/vitest/vitest.mjs"), ...args], {
		cwd: directory,
		stdio: "ignore",
		env: {
			...env,
			FORCE_COLOR: "0",
			MEDIA_CACHE: cacheDir,
			MEDIA_REPORT: output,
			MEDIA_CLEANUP: cleanupFile,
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
	const stop = () => {
		child.kill();
		try {
			rmSync(cacheDir, { recursive: true, force: true });
		} catch (error) {
			console.error(message(error));
		}
	};
	process.once("exit", stop);
	let timedOut = false;
	const deadline = setTimeout(() => {
		timedOut = true;
		child.kill("SIGKILL");
	}, 60000);
	const exitCode = await new Promise<number | null>((resolve, reject) => {
		child.once("error", reject);
		child.once("close", resolve);
	}).finally(() => {
		clearTimeout(deadline);
		process.off("exit", stop);
	});
	// A terminated worker can leave a complete-looking report and even exit with code 1.
	if (timedOut || child.killed || exitCode === null)
		return { ...base, status: "blocked", reason: timedOut ? "Vitest timed out after 60s" : "Vitest was interrupted" };
	if (!existsSync(output)) return { ...base, status: "blocked", reason: "Missing Vitest report" };
	const report: OracleReport = JSON.parse(readFileSync(output, "utf8"));
	const { assertions, issues } = report;
	issues.push(...cleanupIssues(cleanupFile));
	const failed = assertions.filter((test) => test.status === "failed");
	const passed = assertions.filter((test) => test.status === "passed");
	const failures = failed.flatMap((test) => test.failures);
	const failure = failures.find((item) => item.reach) ?? failures[0];
	const example = failure && witness(failure.message, profile, mutation);
	const measurements = failure?.reach;
	const values = {
		seeds: mutation || path ? [seed] : [42, seed],
		runsPerSeed: path ? replayCount(replayFile, seed, path, failed.length > 0) : budgets[profile],
		passed: passed.length,
		...measurements,
		example,
	};
	const hasInvalidReplay = !!path && values.runsPerSeed !== 1;
	if (hasInvalidReplay) issues.push("Replay did not confirm exactly one matching history");
	if (failed.length || issues.length) {
		// Preserve every baseline assertion. Only a single isolated violation can earn mutation credit.
		const isBlocked = hasInvalidReplay || !failed.length || (!!mutation && issues.length > 0);
		const isViolation =
			!issues.length &&
			!report.success &&
			exitCode === 1 &&
			failed.length === 1 &&
			(!mutation || failed[0]?.fullName === generated) &&
			failures.length === 1 &&
			!!measurements &&
			!!example;
		const diagnostics = [...issues, ...failures.map((item) => item.diagnostic)];
		return {
			...base,
			status: isBlocked ? "blocked" : "fail",
			assertion: isViolation ? "reach" : undefined,
			reason: isViolation ? "Reach outside tolerance" : diagnostics.join("\n") || "Vitest assertion failed",
			values,
		};
	}
	const expected = mutation || path ? [generated] : requiredTests;
	const missing = expected.filter((name) => !passed.some((test) => test.fullName === name));
	if (missing.length)
		return { ...base, status: "blocked", reason: `Missing oracle tests: ${missing.join(", ")}`, values };
	if (!report.success || exitCode !== 0)
		return { ...base, status: "blocked", reason: "Vitest campaign incomplete", values };
	return { ...base, status: "pass", values };
}
