import type { Mutation } from "./mutation";
import type { Result } from "./workspace";

export function verdict(edit: Mutation, original: Result, mutant: Result): Result {
	const { feature, check, engine } = original;
	const { assertion, values } = mutant;
	const base = { feature, check, engine, mutation: edit.id, assertion, values };
	if (original.status !== "pass") return { ...base, status: "blocked", reason: "Original did not pass" };
	if (check !== edit.check || mutant.check !== check || mutant.feature !== feature || mutant.engine !== engine)
		return { ...base, status: "blocked", reason: "Original and mutation must exercise the same check and engine" };
	if (mutant.status === "pass") return { ...base, status: "fail", reason: `Survived: ${feature} / ${edit.id}` };
	if (mutant.status !== "fail" || !assertion)
		return { ...base, status: "blocked", reason: mutant.reason ?? "No assertion failure" };
	if (assertion !== edit.assertion)
		return { ...base, status: "fail", reason: `Expected assertion “${edit.assertion}”, got “${assertion}”` };
	return { ...base, status: "pass" };
}
