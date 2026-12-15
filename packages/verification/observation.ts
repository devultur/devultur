import type { Fixture } from "./fixtures";
import type { Reply, Request } from "./session";
import { message, type Result } from "./workspace";

export function sessionAction({ action, ref, name, value }: Request) {
	return { action, ref, name, value };
}

export async function observeRequest(input: Request, fixture: Fixture, dispatch: (input: Request) => Promise<Reply>) {
	const reply = await dispatch(input).catch((error): Reply => ({ status: "blocked", reason: message(error) }));
	const result: Result = {
		feature: fixture,
		check: input.expect ?? "observe",
		engine: input.engine,
		status: reply.status,
		values: reply.values,
		reason: typeof reply.reason === "string" ? reply.reason : undefined,
	};
	return { reply, result };
}
