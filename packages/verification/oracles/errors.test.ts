import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import * as catalog from "../catalog";
import { markdown } from "../evidence";
import { execute } from "../execute";
import { apply } from "../mutation";
import * as workspace from "../workspace";
import { diagnostic } from "./diagnostic";

// Inject into the child process only, so the parent still evaluates an unmodified baseline.
const injection = vi.hoisted(() => ({ edit: "" }));
vi.mock("node:child_process", async (importOriginal) => {
	const childProcess = await importOriginal<typeof import("node:child_process")>();
	return {
		...childProcess,
		spawnSync(command: string, args: string[], options: { env: NodeJS.ProcessEnv }) {
			if (injection.edit) options.env.MEDIA_EDIT = injection.edit;
			return childProcess.spawnSync(command, args, options);
		},
	};
});

afterEach(() => {
	injection.edit = "";
	vi.restoreAllMocks();
});

const feature = catalog.describe("player.reach");
const border = feature.mutations.find((edit) => edit.id === "skip-parent-border")!;
const find = readFileSync(join(workspace.root, border.file), "utf8");
const mutant = apply(find, border);

async function runOracle(challenge: boolean) {
	const save = vi.spyOn(workspace, "save").mockImplementation(() => {});
	const report = await execute({
		command: "oracles",
		challenge,
		engines: [],
		profile: "quick",
		seed: 123,
		selection: { features: [feature.id], files: [], fallback: [] },
	});
	expect(save).toHaveBeenCalledWith(report.run, report);
	return report;
}

it("keeps a failed fixed example ahead of an unrelated rejection", async () => {
	const check = "expect(drive({ ...topFirst, order: [...order, 3, 4, 5, 6] })).toBe(95);";
	injection.edit = JSON.stringify({
		id: "fixed-example",
		file: "packages/verification/oracles/reach.test.ts",
		find: check,
		replace: 'Promise.reject(Error("UNRELATED_REJECTION")); expect(70).toBe(95);',
	});
	const report = await runOracle(false);
	expect(report.status).toBe("fail");
	for (const text of [JSON.stringify(report), markdown(report)]) {
		expect(text).toContain("UNRELATED_REJECTION");
		expect(text).toContain("expected 70 to be 95");
	}
}, 30000);

const interrupted = [
	{
		id: "teardown",
		injection: 'import { afterAll } from "vitest"; afterAll(() => { throw Error("TEARDOWN_FAILED") });',
		diagnostic: "TEARDOWN_FAILED",
	},
	{
		id: "empty",
		injection: 'import { afterAll } from "vitest"; afterAll(() => Promise.any([]));',
		diagnostic: "afterAll",
	},
	{
		id: "each",
		injection: 'import { afterEach } from "vitest"; afterEach(() => { throw Error("AFTER_EACH_FAILURE") });',
		diagnostic: "AFTER_EACH_FAILURE",
	},
	{ id: "rejection", injection: 'Promise.reject(Error("UNHANDLED_REJECTION"));', diagnostic: "UNHANDLED_REJECTION" },
];

it("credits an isolated violation after successful hooks", async () => {
	const replace = `${mutant}\nimport { afterAll, afterEach } from "vitest"; afterEach(() => {}); afterAll(() => {});`;
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations: [{ ...border, find, replace }] });
	const report = await runOracle(true);
	expect(report.status).toBe("pass");
	expect(report.results[1]).toMatchObject({ status: "pass", assertion: "reach", values: { expected: 44, actual: 46 } });
}, 30000);

it("retains the measured reach without crediting a mutation when a hook or rejection interferes", async () => {
	const mutations = interrupted.map(({ id, injection }) => ({
		...border,
		find,
		id,
		replace: `${mutant}\n${injection}`,
	}));
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations });
	const report = await runOracle(true);
	expect(report.status).toBe("partial");
	const evidence = markdown(report);
	expect(evidence).toContain("Mutations caught **0/4**");
	for (const { id, diagnostic } of interrupted) {
		const result = report.results.find((result) => result.mutation === id);
		expect(result).toMatchObject({ status: "blocked", values: { expected: 44, actual: 46 } });
		expect(result?.reason).toContain(diagnostic);
		expect(evidence).toContain(diagnostic);
	}
}, 30000);

it("keeps each driver cause in JSON and Markdown when the driver crashes", async () => {
	const crash = find.replace(border.find, 'throw Error("DRIVER_WRAPPER", { cause: Error("DRIVER_ROOT") });');
	const mutations = [
		{ ...border, find, id: "nested", replace: crash },
		{ ...border, find, id: "both", replace: `${crash}\nPromise.reject(Error("SECONDARY_ERROR"));` },
		{ ...border, find, id: "literal", replace: find.replace(border.find, 'throw "LITERAL_DRIVER";') },
	];
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations });
	const report = await runOracle(true);
	expect(report.status).toBe("partial");
	expect(report.results.map((result) => result.status)).toEqual(["pass", "blocked", "blocked", "blocked"]);
	for (const result of report.results.slice(1, 3)) {
		expect(result.reason).toContain("DRIVER_WRAPPER");
		expect(result.reason).toContain("DRIVER_ROOT");
	}
	expect(report.results[2]?.reason).toContain("SECONDARY_ERROR");
	expect(report.results[3]?.reason).toContain("LITERAL_DRIVER");
	const evidence = markdown(report);
	expect(evidence).toContain("Mutations caught **0/3**");
	for (const message of ["DRIVER_WRAPPER", "DRIVER_ROOT", "LITERAL_DRIVER", "SECONDARY_ERROR"])
		expect(evidence).toContain(message);
}, 30000);

const cleanups = [
	["beforeEach", "beforeEach(() => () => Promise.any([]));"],
	["beforeAll", "beforeAll(() => () => Promise.any([]));"],
	["aroundEach", "aroundEach(async run => { await run(); await Promise.any([]) });"],
	["aroundAll", "aroundAll(async run => { await run(); await Promise.any([]) });"],
	["onTestFailed", "beforeEach(() => { onTestFailed(() => Promise.any([])); });"],
	["onTestFinished", "beforeEach(() => { onTestFinished(() => Promise.any([])); });"],
	["late-onTestFailed", "afterEach(() => { onTestFailed(() => Promise.any([])); });"],
	["late-onTestFinished", "beforeEach(() => () => { onTestFinished(() => Promise.any([])); });"],
] as const;

it("blocks a rejected cleanup even when its AggregateError has no members", async () => {
	const mutations = cleanups.map(([id, source]) => ({
		...border,
		find,
		id,
		replace: `${mutant}\nimport { beforeEach, afterEach, beforeAll, aroundEach, aroundAll, onTestFailed, onTestFinished } from "vitest"; ${source}`,
	}));
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations });
	const report = await runOracle(true);
	expect(report.status).toBe("partial");
	expect(markdown(report)).toContain(`Mutations caught **0/${cleanups.length}**`);
	for (const [name] of cleanups) {
		const result = report.results.find((result) => result.mutation === name);
		expect(result).toMatchObject({ status: "blocked", values: { expected: 44, actual: 46 } });
		expect(result?.reason).toContain(name.replace("late-", ""));
	}
}, 60000);

it("requires the fixed 95px regression in a full campaign", async () => {
	const find = 'it("reserves all 95px';
	injection.edit = JSON.stringify({
		id: "skipped",
		file: "packages/verification/oracles/reach.test.ts",
		find,
		replace: find.replace("it(", "it.skip("),
	});
	const report = await runOracle(false);
	expect(report.status).toBe("blocked");
	expect(report.results[0]?.values).toMatchObject({ passed: 12 });
	expect(markdown(report)).toContain("95px");
}, 30000);

it("retains structured and aggregate causes in the evidence", async () => {
	const mutations = [
		{
			...border,
			find,
			id: "object",
			replace: find.replace(border.find, 'throw Error("wrapper", {cause:{code:"OBJECT_ROOT"}});'),
		},
		{
			...border,
			find,
			id: "aggregate",
			replace: find.replace(border.find, 'throw new AggregateError([Error("ROOT_A"),Error("ROOT_B")], "many");'),
		},
		{
			...border,
			find,
			id: "rejected",
			replace: `${mutant}\nPromise.reject(new AggregateError([Error("UNHANDLED_A"), Error("UNHANDLED_B")]));`,
		},
	];
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations });
	const report = await runOracle(true);
	expect(report.results.map((result) => result.status)).toEqual(["pass", "blocked", "blocked", "blocked"]);
	for (const text of [JSON.stringify(report), markdown(report)]) {
		for (const message of ["OBJECT_ROOT", "ROOT_A", "ROOT_B", "UNHANDLED_A", "UNHANDLED_B"])
			expect(text).toContain(message);
	}
}, 30000);

function fixture(scope: "file" | "worker", cleanup: string) {
	return `
		import { it, expect } from "vitest";
		const resourceTest = it.extend({
			resource: [async ({}, use) => {
				await use(1);
				${cleanup}
			}, { scope: "${scope}" }]
		});
		resourceTest.beforeAll(({ resource }) => { expect(resource).toBe(1); });
	`;
}

it("keeps a symbol message when the cleanup error is formatted locally", () => {
	expect(diagnostic({ message: Symbol("cleanup") })).toContain("Symbol(cleanup)");
});

const rejectedFixtures = [
	["file", 'throw Error("BASELINE_CLEANUP");', "BASELINE_CLEANUP"],
	["file", "await Promise.any([]);", "file"],
	["file", "await Promise.reject([]);", "file"],
	["worker", 'throw Error("WORKER_FAILED");', "WORKER_FAILED"],
	["worker", 'throw { message: Symbol("cleanup") };', "Symbol(cleanup)"],
	[
		"worker",
		'void Promise.reject(Error("WORKER_UNHANDLED")); await new Promise(done => setImmediate(done));',
		"WORKER_UNHANDLED",
	],
	["worker", 'void Promise.reject(Error("LAST_REJECTION"));', "LAST_REJECTION"],
	[
		"worker",
		'queueMicrotask(() => { throw Error("UNCAUGHT_WORKER"); }); await new Promise(done => setImmediate(done));',
		"UNCAUGHT_WORKER",
	],
	["worker", 'process.nextTick(() => { throw Error("NEXT_TICK"); });', "NEXT_TICK"],
	["worker", 'throw Error("CLOSE_FAILED", { cause: { get code() { throw Error("DISPOSED"); } } });', "CLOSE_FAILED"],
] as const;

it("requires successful file and worker fixture cleanup before crediting a mutation", async () => {
	const mutations = rejectedFixtures.map(([scope, cleanup], index) => ({
		...border,
		find,
		id: `${scope}-${index}`,
		replace: mutant + fixture(scope, cleanup),
	}));
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations });
	const report = await runOracle(true);
	expect(report.status).toBe("partial");
	const evidence = markdown(report);
	expect(evidence).toContain(`Mutations caught **0/${mutations.length}**`);
	for (const [index, [, , diagnostic]] of rejectedFixtures.entries()) {
		const result = report.results[index + 1];
		expect(result).toMatchObject({ status: "blocked", values: { expected: 44, actual: 46 } });
		expect(result?.reason).toContain(diagnostic);
		expect(evidence).toContain(diagnostic);
	}
}, 60000);

it("credits a violation after successful file and worker fixture cleanup", async () => {
	const mutations = (["file", "worker"] as const).map((scope) => ({
		...border,
		find,
		id: scope,
		replace: mutant + fixture(scope, "await Promise.resolve();"),
	}));
	vi.spyOn(catalog, "describe").mockReturnValue({ ...feature, mutations });
	const report = await runOracle(true);
	expect(report.status).toBe("pass");
	expect(markdown(report)).toContain("Mutations caught **2/2**");
}, 30000);

it.each(rejectedFixtures)(
	"blocks a clean baseline with rejected %s fixture cleanup %s",
	async (scope, cleanup, diagnostic) => {
		injection.edit = JSON.stringify({
			...border,
			find,
			replace: find + fixture(scope, cleanup),
		});
		const report = await runOracle(false);
		expect(report.status).toBe("blocked");
		expect(report.results[0]?.values).toMatchObject({ passed: 13 });
		expect(markdown(report)).toContain(diagnostic);
	},
	30000,
);
