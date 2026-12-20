import { randomInt } from "node:crypto";
import { parseArgs } from "node:util";
import { z } from "zod";
import { markdown, readEvidence } from "./evidence";
import { fixtures } from "./fixtures";
import { budgets } from "./oracles/settings";
import { dashboard, type Progress } from "./progress";
import { actions, expectations, session } from "./session";
import { engines, message } from "./workspace";

const string = { type: "string" } as const,
	boolean = { type: "boolean" } as const;
let progress: Progress | undefined;
async function main() {
	const {
		positionals: [command, ...ids],
		values,
	} = parseArgs({
		allowPositionals: true,
		options: {
			json: boolean,
			base: string,
			head: string,
			number: string,
			file: { type: "string", multiple: true },
			changed: boolean,
			engine: string,
			profile: string,
			challenge: boolean,
			seed: string,
			path: string,
			mutation: string,
			session: string,
			fixture: string,
			revision: string,
			action: string,
			ref: string,
			value: string,
			name: string,
			expect: string,
			markdown: boolean,
			run: string,
		},
	});
	const profile = z.enum(["quick", "standard", "deep"]).parse(values.profile ?? "standard");
	const selected = [...new Set((values.engine ?? "chromium").split(",").map((name) => z.enum(engines).parse(name)))];
	const seed = z.coerce
		.number()
		.int()
		.min(-2147483648)
		.max(2147483647)
		.parse(values.seed ?? randomInt(1, 2147483647));
	if (values.path !== undefined && (!values.seed || !/^\d+(:\d+)*$/.test(values.path)))
		throw Error("A replay path requires --seed and a numeric shrink path");
	if (values.file?.some((file) => !file.trim())) throw Error("Expected a non-empty file path");
	if (values.base !== undefined && !values.base.trim()) throw Error("Expected a base ref");
	if (command === "round") {
		if (seed === 42) throw Error("Choose a second seed distinct from the fixed seed 42");
		if (!values.base || !values.number) throw Error("A round requires --number and --base");
		const allowed = new Set(["number", "base", "head", "seed", "json"]);
		if (ids.length || Object.keys(values).some((key) => !allowed.has(key)))
			throw Error(
				"A round always runs the full deep suite. Only --number, --base, --head, --seed and --json are supported.",
			);
		const { verifyRound } = await import("./round");
		const number = z.coerce.number().int().positive().parse(values.number);
		progress = dashboard(`Media verification · Round ${number}`);
		return verifyRound({ number, base: values.base, head: values.head ?? "HEAD", seed }, progress);
	}
	if (values.head !== undefined || values.number !== undefined) throw Error("--head and --number require round");
	if (values.base && !values.changed) throw Error("--base requires --changed");
	if (command === "evidence") {
		const report = readEvidence(values.run ?? values.session);
		if (values.markdown) return { status: report.status, markdown: markdown(report) };
		return report;
	}
	if (command === "cleanup") return session({ command, ...values, engine: selected[0] });
	const { audit, describe, features, plan } = await import("./catalog");
	if (!command || command === "capabilities")
		return {
			status: "pass",
			features: features.map((feature) => feature.id),
			fixtures,
			actions,
			expectations,
			engines,
			profiles: budgets,
			limits: features.flatMap((feature) => feature.limits),
		};
	if (command === "describe") {
		const feature = describe(ids[0]);
		return {
			status: "pass",
			...feature,
			entries: Object.fromEntries(feature.fixtures.map((name) => [name, fixtures[name as keyof typeof fixtures]])),
		};
	}
	if (command === "audit") return audit();
	if (command === "plan") return { status: "pass", ...plan(ids, values) };
	if (["run", "challenge", "oracles"].includes(command)) {
		const { execute } = await import("./execute");
		const isOracle = command === "oracles";
		const challenge = command === "challenge" || !!values.challenge;
		if ((values.mutation || values.path) && (!isOracle || challenge))
			throw Error("Replay with oracles without --challenge");
		progress = dashboard(`Media verification · ${command}`);
		return execute(
			{
				command,
				profile,
				seed,
				selection: isOracle ? plan(["player.reach"], {}) : plan(ids, values),
				engines: isOracle ? [] : selected,
				challenge,
				path: values.path,
				mutation: values.mutation,
			},
			progress,
		);
	}
	if (!["doctor", "launch", "snapshot", "drive", "observe", "cleanup"].includes(command))
		throw Error(
			"Expected capabilities, describe, audit, plan, round, run, challenge, oracles, doctor, launch, snapshot, drive, observe, evidence or cleanup",
		);
	return session({ command, ...values, engine: selected[0] });
}
try {
	const reply = await main();
	if ("results" in reply && Array.isArray(reply.results)) progress?.finish(reply.status, reply.results);
	if ("markdown" in reply && !process.argv.includes("--json")) console.log(reply.markdown);
	else console.log(JSON.stringify(reply));
	if (reply.status !== "pass") process.exitCode = 1;
} catch (error) {
	progress?.finish("blocked", undefined, message(error));
	console.log(JSON.stringify({ status: "blocked", reason: message(error) }));
	process.exitCode = 1;
}
