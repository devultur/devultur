import { inspect } from "node:util";

export function diagnostic(error: unknown, depth = 0): string {
	if (depth >= 10) return "[cause depth exceeded]";
	try {
		return describeError(error, depth);
	} catch {
		return "[unreadable error]";
	}
}

function describeError(error: unknown, depth: number): string {
	if (error === null || typeof error !== "object") return String(error);
	const { message, name, cause, errors, code } = error as {
		message?: unknown;
		name?: unknown;
		cause?: unknown;
		errors?: unknown;
		code?: unknown;
	};
	const label = message || name;
	const details = [typeof label === "string" ? label : inspect(error, { depth: 4, customInspect: false })];
	if ((message || name) && code !== undefined) details.push(`Code ${inspect(code, { customInspect: false })}`);
	if (cause !== undefined) details.push(`Caused by ${diagnostic(cause, depth + 1)}`);
	if (Array.isArray(errors)) {
		for (const member of errors) details.push(diagnostic(member, depth + 1));
	}
	return details.join("\n");
}
