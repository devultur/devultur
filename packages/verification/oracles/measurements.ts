import { writeFileSync } from "node:fs";
import type { Reporter, TestCase } from "vitest/node";
import { z } from "zod";
import { diagnostic } from "./diagnostic";

// Vitest serializes the numeric fields on an error's cause as strings.
const pixels = z.union([z.number(), z.string().trim().min(1)]).pipe(z.coerce.number());
const violation = z.object({
	cause: z.object({
		name: z.literal("OracleViolation"),
		message: z.string().startsWith('player.reach violated at checkpoint "reach"'),
		expected: pixels,
		actual: pixels,
	}),
});

function assertion(test: TestCase) {
	const { state, errors = [] } = test.result();
	const failures = errors.map((error) => {
		const parsed = violation.safeParse(error);
		const reach = parsed.success ? parsed.data.cause : undefined;
		return {
			message: error.message,
			diagnostic: diagnostic(error),
			reach: reach && { expected: reach.expected, actual: reach.actual },
		};
	});
	return { fullName: test.fullName, status: state, failures };
}

export type OracleReport = {
	success: boolean;
	issues: string[];
	assertions: ReturnType<typeof assertion>[];
};

// An empty AggregateError can leave a hook unfinished without a serialized suite error.
export default class ReachMeasurements implements Reporter {
	private readonly pendingHooks = new Set<string>();

	onHookStart: NonNullable<Reporter["onHookStart"]> = ({ name, entity }) => {
		this.pendingHooks.add(`${name} on ${entity.id}`);
	};

	onHookEnd: NonNullable<Reporter["onHookEnd"]> = ({ name, entity }) => {
		this.pendingHooks.delete(`${name} on ${entity.id}`);
	};

	onTestRunEnd: NonNullable<Reporter["onTestRunEnd"]> = (modules, unhandled, reason) => {
		const suites = modules.flatMap((module) => [module, ...module.children.allSuites()]);
		const errors = [...unhandled, ...suites.flatMap((suite) => suite.errors())];
		const issues = errors.map((error) => diagnostic(error));
		for (const hook of this.pendingHooks) issues.push(`Unfinished Vitest hook ${hook}`);
		if (reason === "interrupted") issues.push("Vitest interrupted");
		const report: OracleReport = {
			success: reason === "passed",
			issues,
			assertions: modules.flatMap((module) => Array.from(module.children.allTests(), assertion)),
		};
		writeFileSync(process.env.MEDIA_REPORT!, JSON.stringify(report));
	};
}
