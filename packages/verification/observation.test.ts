import { expect, it } from "vitest";
import { observeRequest, sessionAction } from "./observation";
import { overall } from "./workspace";

it("preserves replay arguments in JSON without copying the session or snapshot ID", () => {
	const steps = [
		{ action: "resize", value: "800x600" },
		{ action: "volume", value: "0" },
		{ action: "seek", value: "4" },
		{ action: "caption", value: "es" },
		{ action: "press", value: "m" },
		{ action: "style", ref: "controls", name: "margin-bottom", value: "24px" },
	];
	const actions = steps.map((step) =>
		sessionAction({ ...step, command: "drive", engine: "chromium", session: "session", revision: "rev" }),
	);
	expect(JSON.parse(JSON.stringify(actions))).toEqual(steps);
});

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
