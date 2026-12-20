import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Round } from "./round";
import { overall, paths, type Result, runs, type Status } from "./workspace";
export type Report = {
	round?: Round;
	run: string;
	commit: string;
	dirty: boolean;
	source: string;
	status: Status;
	results: Result[];
	profile?: string;
	challenge?: boolean;
	mutation?: string;
	path?: string;
	seed?: number;
};
export function readEvidence(id?: string): Report {
	const latest = () =>
		readdirSync(runs)
			.filter((file) => file.endsWith(".json"))
			.sort((a, b) => statSync(join(runs, b)).mtimeMs - statSync(join(runs, a)).mtimeMs)[0]
			?.slice(0, -5);
	const file = paths(id ?? latest() ?? "").report;
	return JSON.parse(readFileSync(file, "utf8"));
}
export function markdown(report: Report) {
	const { results } = report;
	const originals = results.filter((result) => report.mutation || !result.mutation);
	const edits = report.mutation ? [] : results.filter((result) => result.mutation);
	const caught = edits.filter((edit) => edit.status === "pass");
	const lines = [
		"## Evidence",
		"",
		`- Media verification **${report.status}** on ${report.commit.slice(0, 10)} (${report.dirty ? "dirty" : "clean"}, source ${report.source.slice(0, 12)}, ${report.profile ?? "session"}).`,
	];
	if (report.round) {
		const { number, head, base, audit, plan, doctors } = report.round;
		lines.push(
			`- Round **${number}** reviewed \`${head}\` against \`${base}\`. Run \`${report.run}\`.`,
			`- Audit **${audit.status}** across ${audit.features} features, ${audit.fixtures} fixtures, ${audit.checks} checks and ${audit.mutations} mutations.`,
			`- Doctor — ${doctors.map((item) => `${item.engine} ${item.status}`).join(", ")}.`,
			`- Plan selected ${plan.features.length} features from ${plan.files.length} changed paths. The round requests every feature.`,
		);
		for (const engine of ["chromium", "firefox", "webkit", "vitest"]) {
			const perEngine = originals.filter((item) => item.engine === engine && item.feature !== "verification");
			if (perEngine.length)
				lines.push(
					`- ${engine} passed ${perEngine.filter((item) => item.status === "pass").length}/${perEngine.length} checks.`,
				);
		}
	}
	for (const feature of new Set(originals.map((result) => result.feature))) {
		const checks = originals.filter((result) => result.feature === feature);
		const engines = [...new Set(checks.map((result) => result.engine))];
		const states = engines.map(
			(engine) =>
				`${engine} ${overall(checks.filter((result) => result.engine === engine).map((result) => result.status))}`,
		);
		lines.push(`- ${feature} — ${states.join(", ")}.${feature === "player.agent" ? " Synthetic HLS manifest." : ""}`);
	}
	if (edits.length) {
		const names = caught.length && !report.round ? ` — ${caught.map((edit) => edit.mutation).join(", ")}` : "";
		lines.push(`- Mutations caught **${caught.length}/${edits.length}**${names}.`);
	}
	const oracle = originals.find((result) => result.check === "oracle")?.values as
		| { seeds: number[]; runsPerSeed: number }
		| undefined;
	if (report.mutation || report.path) {
		const subject = report.mutation ? `mutation ${report.mutation}` : "original";
		const path = report.path ? `, shrink path ${report.path}` : "";
		lines.push(`- Reach oracle replay on ${subject}, seed ${report.seed}${path}.`);
	} else if (oracle) {
		const campaign = originals.find((result) => result.check === "oracle");
		const unit = campaign?.status === "pass" ? "cases" : "planned cases";
		lines.push(`- Reach oracle seeds ${oracle.seeds.join(", ")}, ${oracle.runsPerSeed} ${unit} per seed.`);
	}
	const gaps = new Set<string>();
	const grouped = new Map<string, string[]>();
	for (const result of results) {
		if (result.status === "pass") continue;
		const reason = `${result.engine} ${result.status} — ${result.reason ?? "expectation not met"}`;
		const names = grouped.get(reason) ?? [];
		names.push(result.mutation ?? result.check);
		grouped.set(reason, names);
	}
	for (const [reason, names] of grouped) gaps.add(`${reason} (${names.join(", ")}).`);
	const sweeps = originals.filter((result) => result.check === "sweep" && result.status === "pass");
	if (sweeps.length) {
		const samples = sweeps.flatMap((result) => result.values as { details: { count: number } }[]);
		const count = samples.reduce((total, sample) => total + sample.details.count, 0);
		lines.push(
			`- Fractional reach sweep passed at all ${count} measured combinations across ${sweeps.length} engines.`,
		);
	}
	if (
		report.profile &&
		originals.some((result) => result.feature === "player.reach" && result.engine !== "vitest") &&
		!originals.some((result) => result.check === "sweep")
	)
		gaps.add("Width and root-font sweep outside this profile.");
	if (report.profile && !report.mutation && !report.path && !edits.length)
		gaps.add(
			report.challenge
				? "Mutation challenges were requested but did not run."
				: "Mutation challenges were not requested.",
		);
	if (gaps.size) lines.push("", "### Gaps", "", ...[...gaps].map((gap) => `- ${gap}`));
	if (!results.length) lines.push("- No checks executed.");
	return lines.join("\n");
}
