import { describe, type Feature } from "./catalog";
import type { Mutation } from "./mutation";
import { type Campaign, oracle } from "./oracles/run";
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
async function baseline(options: Options, features: Feature[]) {
	const results: Result[] = [];
	if (options.command !== "oracles") {
		for (const engine of options.engines) {
			const jobs = features.flatMap((feature) => jobsFor(feature, options, engine));
			try {
				results.push(...(await runBrowser(jobs)));
			} catch (error) {
				results.push(...jobs.map((job) => ({ ...job, status: "blocked" as const, reason: message(error) })));
			}
		}
	}
	const edits = features.flatMap((feature) => feature.mutations).filter((edit) => edit.check === "oracle");
	const edit = edits.find((edit) => edit.id === options.mutation);
	if (options.mutation && !edit) throw Error("Unknown oracle mutation");
	if (features.some((feature) => feature.checks.includes("oracle")))
		results.push({ ...oracle(options, edit), mutation: edit?.id });
	return results;
}
async function challenge(edit: Mutation, original: Result, options: Options): Promise<Result> {
	const { engine, feature, check } = original;
	const base = { feature, check, engine, mutation: edit.id };
	if (original.status !== "pass") return { ...base, status: "blocked", reason: "Original did not pass" };
	try {
		const mutant =
			engine === "vitest"
				? oracle({ ...options, seed: 42 }, edit)
				: (await runBrowser([{ feature, check, engine, profile: options.profile }], edit))[0]!;
		const { assertion, values } = mutant;
		if (mutant.status === "fail" && assertion) return { ...base, status: "pass", assertion, values };
		if (mutant.status === "pass")
			return { ...base, status: "fail", reason: `Survived: ${feature} / ${edit.id}`, values };
		return { ...base, status: "blocked", reason: mutant.reason ?? "No assertion failure", values };
	} catch (error) {
		return { ...base, status: "blocked", reason: message(error) };
	}
}
async function challenges(options: Options, features: Feature[], originals: Result[]) {
	const results: Result[] = [];
	for (const feature of features) {
		for (const edit of feature.mutations) {
			if (options.command === "oracles" && edit.check !== "oracle") continue;
			const candidates = originals.filter((result) => result.feature === feature.id && result.check === edit.check);
			const original = candidates.find((result) => result.status === "pass") ?? candidates[0];
			if (!original) throw Error(`Missing original for ${edit.id}`);
			results.push(await challenge(edit, original, options));
		}
	}
	return results;
}
export async function execute(options: Options) {
	const run = newId();
	const version = revision();
	const features = options.selection.features.map(describe);
	const results = await baseline(options, features);
	if (options.challenge) results.push(...(await challenges(options, features, results)));
	if (version.source !== revision().source)
		results.push({
			feature: "workspace",
			check: "source",
			engine: "vitest",
			status: "partial",
			reason: "Source changed during verification",
		});
	const status: Status = overall(results.map((result) => result.status));
	const report = { run, ...version, ...options, status, results };
	save(run, report);
	return report;
}
