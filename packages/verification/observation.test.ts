import { expect, it } from "vitest";
import { observeRequest } from "./observation";
import { overall } from "./workspace";

it("preserves a blocked observation after an earlier success", async () => {
	const input = { command: "observe", engine: "firefox" as const, expect: "above-seek" };
	const { reply, result } = await observeRequest(input, "frame", async () => {
		throw Error("Frame unavailable");
	});
	expect(reply.status).toBe("blocked");
	expect(result).toMatchObject({
		check: "above-seek",
		engine: "firefox",
		status: "blocked",
		reason: "Error: Frame unavailable",
	});
	expect(overall(["pass", result.status])).toBe("partial");
});
