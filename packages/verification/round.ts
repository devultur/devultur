import { writeFileSync } from "node:fs";
import { audit, features, plan } from "./catalog";
import { markdown, type Report } from "./evidence";
import { execute, type Options } from "./execute";
import type { Progress } from "./progress";
import { session } from "./session";
import { engines, git, message, newId, overall, paths, type Result, revision, save } from "./workspace";

type Input = { number: number; base: string; head: string; seed: number };
export type Round = {
	number: number;
	head: string;
	base: string;
	mergeBase: string;
	plan: ReturnType<typeof plan>;
	audit: ReturnType<typeof audit>;
	doctors: Awaited<ReturnType<typeof session>>[];
};

const commitOf = (ref: string) => git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();

// A stacked verification branch may add the runner, but never substitute different player sources.
export function reviewScope(base: string, head: string) {
	const target = commitOf(head);
	const against = commitOf(base);
	const mergeBase = git("merge-base", against, target).trim();
	const files = git("diff", "--no-renames", "--name-only", "-z", mergeBase, target, "--").split("\0").filter(Boolean);
	const hasToolkit = !!git("ls-tree", "--name-only", "-z", target, "--", "packages/verification");
	const pathsToCompare = hasToolkit ? [] : ["packages", ":(exclude)packages/verification/**"];
	const drift = git("diff", "--no-renames", "--name-only", "-z", target, "HEAD", "--", ...pathsToCompare)
		.split("\0")
		.filter(Boolean);
	if (drift.length)
		throw Error(`Reviewed packages differ from the verification checkout: ${drift.slice(0, 3).join(", ")}`);
	return { head: target, base: against, mergeBase, plan: plan([], { file: files }) };
}

export function coverage(results: Result[]) {
	const missing: string[] = [];
	for (const feature of features) {
		for (const check of feature.checks) {
			const targets = check === "oracle" ? ["vitest"] : feature.engines;
			for (const engine of targets) {
				if (
					!results.some(
						(item) => !item.mutation && item.feature === feature.id && item.check === check && item.engine === engine,
					)
				)
					missing.push([feature.id, check, engine].join("/"));
			}
		}
		for (const edit of feature.mutations) {
			if (
				!results.some((item) => item.feature === feature.id && item.check === edit.check && item.mutation === edit.id)
			)
				missing.push(edit.id);
		}
	}
	return missing;
}

export async function verifyRound(input: Input, progress?: Progress) {
	const start = revision();
	const scope = reviewScope(input.base, input.head);
	const doctors = [];
	for (const engine of engines) {
		progress?.show(`Preflight · ${engine}`);
		doctors.push(await session({ command: "doctor", engine }));
	}
	const round: Round = { number: input.number, ...scope, audit: audit(), doctors };
	const configuration = {
		command: "round",
		profile: "deep",
		challenge: true,
		engines: [...engines],
		selection: plan([], {}),
		seed: input.seed,
	} satisfies Options;
	const results: Result[] = [];
	const gap = (check: string, reason: string, status: "blocked" | "fail" = "blocked") =>
		results.push({ feature: "verification", engine: "vitest", check, status, reason });
	if (start.dirty) gap("checkout", "Commit the changes before recording a round");
	for (const error of round.audit.errors) gap("audit", error, "fail");
	for (const doctor of doctors) {
		if (doctor.status !== "pass")
			gap(
				"doctor",
				`${doctor.engine} unavailable on port ${doctor.port} (installed: ${doctor.isInstalled}, port free: ${doctor.isAvailable})`,
			);
	}
	let run = progress?.run ?? newId();
	if (!results.length) {
		try {
			// The deep challenge runs one shared baseline, including the two-seed oracle, then every mapped mutation.
			const execution = await execute(configuration, progress);
			run = execution.run;
			results.push(...execution.results);
			const missing = coverage(results);
			if (missing.length) gap("coverage", `Missing results: ${missing.join(", ")}`);
		} catch (error) {
			gap("execution", message(error));
		}
	}
	// Preserve observations even if a ref or the checkout disappears while browsers run.
	try {
		const end = revision();
		if (end.commit !== start.commit || end.source !== start.source || end.dirty !== start.dirty)
			gap("checkout", "Verification checkout changed during the round", "fail");
	} catch (error) {
		gap("checkout", message(error), "fail");
	}
	for (const ref of ["head", "base"] as const) {
		try {
			if (commitOf(input[ref]) !== scope[ref]) gap("refs", `Review ${ref} moved during the round`, "fail");
		} catch {
			gap("refs", `Review ${ref} could no longer be resolved`, "fail");
		}
	}
	const report = {
		...configuration,
		...start,
		run,
		round,
		status: overall(results.map((result) => result.status)),
		results,
	} satisfies Report & typeof configuration;
	progress?.show("Saving round evidence", results);
	save(run, report);
	const evidence = paths(run).report.replace(/\.json$/, ".md");
	writeFileSync(evidence, `${markdown(report)}\n`, { mode: 0o600 });
	return { ...report, evidence };
}
