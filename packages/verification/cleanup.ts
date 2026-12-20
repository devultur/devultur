import { message, type Result } from "./workspace";

// Teardown errors are separate observations. They cannot replace a measurement or kill a mutant.
export async function cleanup(
	engine: Result["engine"],
	resource: string,
	release: () => Promise<void> | void,
	issues: Result[],
) {
	try {
		await release();
	} catch (error) {
		issues.push({
			feature: "verification",
			engine,
			check: "cleanup",
			status: "blocked",
			reason: `${resource} — ${message(error)}`,
		});
	}
}
