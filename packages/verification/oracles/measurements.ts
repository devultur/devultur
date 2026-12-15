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

// Attach values to the failed assertion before Vitest writes its JSON report.
export default class ReachMeasurements implements Reporter {
	onTestCaseResult(test: TestCase) {
		const errors = test.result().errors;
		if (errors?.length !== 1) return;
		const parsed = violation.safeParse(errors[0]);
		if (!parsed.success) return;
		const { expected, actual } = parsed.data.cause;
		Object.assign(test.meta(), { reach: { expected, actual } });
	}
}
