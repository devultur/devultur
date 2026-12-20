import { describe, type Feature } from "./catalog";
import { verdict } from "./challenge";
import type { Mutation } from "./mutation";
import { type Campaign, oracle } from "./oracles/run";
import type { Progress } from "./progress";
import { checks, runBrowser } from "./runner";
import { type Engine, message, newId, overall, type Result, revision, type Status, save } from "./workspace";

type Selection = { features: string[]; files: string[]; fallback: string[]; base?: string };
export type Options = Campaign & {
	command: string;
	selection: Selection;
	engines: Engine[];
	challenge: boolean;
	mutation?: string;
};
function jobsFor(feature: Feature, options: Options, engine: Engine) {
	if (!feature.engines.includes(engine)) return [];
	return feature.checks
		.filter((name) => name !== "oracle" && (!checks[name]?.deep || options.challenge || options.profile === "deep"))
		.map((check) => ({ feature: feature.id, check, engine, profile: options.profile }));
}
function selectedEdits(options: Options, feature: Feature) {
	return feature.mutations.filter((edit) => options.command !== "oracles" || edit.check === "oracle");
}

async function baseline(options: Options, features: Feature[], progress?: Progress) {
	const results: Result[] = [];
	const engines = options.command === "oracles" ? [] : options.engines;
	const groups = engines.map((engine) => ({
		engine,
		jobs: features.flatMap((feature) => jobsFor(feature, options, engine)),
	}));
	const hasOracle = features.some((feature) => feature.checks.includes("oracle"));
	progress?.plan([
		...groups.map(({ engine, jobs }) => ({ name: engine, count: jobs.length })),
		{ name: "Reach oracle", count: Number(hasOracle) },
		{
			name: "Mutations",
			count: options.challenge ? features.flatMap((feature) => selectedEdits(options, feature)).length : 0,
		},
	]);
	for (const { engine, jobs } of groups) {
		if (options.command === "round") console.error(`Running ${jobs.length} checks on ${engine}`);
		try {
			progress?.show(`Starting ${engine}`, results);
			results.push(
				...(await runBrowser(jobs, undefined, (job, done, issues) =>
					progress?.show(job ? [engine, job.feature, job.check].join(" · ") : `Closing ${engine}`, () =>
						results.concat(done, issues),
					),
				)),
			);
		} catch (error) {
			results.push(...jobs.map((job) => ({ ...job, status: "blocked" as const, reason: message(error) })));
		}
	}
	const edits = features.flatMap((feature) => feature.mutations).filter((edit) => edit.check === "oracle");
	const edit = edits.find((edit) => edit.id === options.mutation);
	if (options.mutation && !edit) throw Error("Unknown oracle mutation");
	if (hasOracle) {
		progress?.show("Reach oracle", results);
		if (options.command === "round") console.error(`Running reach oracle with seeds 42 and ${options.seed}`);
		results.push(...(await oracle(options, edit)));
	}
	return results;
}
async function challenge(edit: Mutation, original: Result, options: Options): Promise<Result[]> {
	const { engine, feature, check } = original;
	const base = { feature, check, engine, mutation: edit.id };
	if (original.status !== "pass") return [{ ...base, status: "blocked", reason: "Original did not pass" }];
	try {
		const [mutant, ...issues] =
			engine === "vitest"
				? await oracle({ ...options, seed: 42 }, edit)
				: await runBrowser([{ feature, check, engine, profile: options.profile }], edit);
		if (!mutant) throw Error("Missing mutation result");
		return [verdict(edit, original, mutant), ...issues];
	} catch (error) {
		return [{ ...base, status: "blocked", reason: message(error) }];
	}
}
async function challenges(options: Options, features: Feature[], originals: Result[], progress?: Progress) {
	const results: Result[] = [];
	for (const feature of features) {
		if (options.command === "round")
			console.error(`Challenging ${feature.id} with ${feature.mutations.length} mutations`);
		for (const edit of selectedEdits(options, feature)) {
			const candidates = originals.filter((result) => result.feature === feature.id && result.check === edit.check);
			const original = candidates.find((result) => result.status === "pass") ?? candidates[0];
			progress?.show(["Mutation", original?.engine, feature.id, edit.id].filter(Boolean).join(" · "), () =>
				originals.concat(results),
			);
			if (!original) {
				results.push({
					feature: feature.id,
					engine: edit.check === "oracle" ? "vitest" : feature.engines[0]!,
					check: edit.check,
					mutation: edit.id,
					status: "blocked",
					reason: "Missing original",
				});
				continue;
			}
			results.push(...(await challenge(edit, original, options)));
		}
	}
	return results;
}
function checkSource(start: ReturnType<typeof revision>, results: Result[]) {
	const base = { feature: "workspace", check: "source", engine: "vitest" } as const;
	try {
		const end = revision();
		if (end.source === start.source && end.commit === start.commit && end.dirty === start.dirty) return;
		results.push({ ...base, status: "partial", reason: "Source changed during verification" });
	} catch (error) {
		results.push({ ...base, status: "blocked", reason: message(error) });
	}
}

export async function execute(options: Options, progress?: Progress) {
	const run = progress?.run ?? newId();
	const version = revision();
	const features = options.selection.features.map(describe);
	const results = await baseline(options, features, progress);
	if (options.challenge) results.push(...(await challenges(options, features, results, progress)));
	progress?.show("Checking source and saving results", results);
	// Rounds recheck both refs and the checkout before saving their combined evidence.
	if (options.command !== "round") checkSource(version, results);
	const status: Status = overall(results.map((result) => result.status));
	const report = { run, ...version, ...options, status, results };
	if (options.command !== "round") save(run, report);
	return report;
}
