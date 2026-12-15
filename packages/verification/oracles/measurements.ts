import { writeFileSync } from "node:fs";
import type { Reporter, TestCase } from "vitest/node";
import { z } from "zod";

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
	const parsed = errors.length === 1 ? violation.safeParse(errors[0]) : undefined;
	const reach = parsed?.success ? parsed.data.cause : undefined;
	return {
		fullName: test.fullName,
		status: state,
		failureMessages: errors.map((error) => error.message),
		causes: errors.map((error) => error.cause?.message).filter(Boolean),
		reach: reach && { expected: reach.expected, actual: reach.actual },
	};
}

export type OracleReport = {
	success: boolean;
	issues: string[];
	assertions: ReturnType<typeof assertion>[];
};

// A failed property can coexist with a broken suite or an unhandled rejection.
export default class ReachMeasurements implements Reporter {
	onTestRunEnd: NonNullable<Reporter["onTestRunEnd"]> = (modules, unhandled, reason) => {
		const suites = modules.flatMap((module) => [module, ...module.children.allSuites()]);
		const errors = [...unhandled, ...suites.flatMap((suite) => suite.errors())];
		const issues = errors.map((error) => error.message || error.name || "Unknown Vitest error");
		if (reason === "interrupted") issues.push("Vitest interrupted");
		const report: OracleReport = {
			success: reason === "passed",
			issues,
			assertions: modules.flatMap((module) => Array.from(module.children.allTests(), assertion)),
		};
		writeFileSync(process.env.MEDIA_REPORT!, JSON.stringify(report));
	};
}
