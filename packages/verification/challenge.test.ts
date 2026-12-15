import { expect, it } from "vitest";
import { verdict } from "./challenge";
import type { Result } from "./workspace";

const original: Result = { feature: "player.layout", check: "layout", engine: "chromium", status: "pass" };
const edit = { id: "no-icon", check: "layout", file: "fixture", find: "icon", replace: "", assertion: "buttons" };
const caught: Result = { ...original, status: "fail", assertion: "buttons" };
it("only credits the declared assertion on a passing original", () => {
	expect(verdict(edit, original, caught).status).toBe("pass");
	expect(verdict(edit, original, { ...caught, assertion: "row" })).toMatchObject({
		status: "fail",
		mutation: edit.id,
		assertion: "row",
	});
	expect(verdict(edit, original, original)).toMatchObject({ status: "fail", mutation: edit.id });
	expect(verdict(edit, { ...original, status: "fail" }, caught).status).toBe("blocked");
	expect(verdict(edit, original, { ...caught, engine: "firefox" }).status).toBe("blocked");
	expect(verdict(edit, original, { ...caught, assertion: undefined, reason: "page crashed" }).status).toBe("blocked");
});
