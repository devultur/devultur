import { readFileSync, rmSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { dashboard } from "./progress";
import { paths, type Result } from "./workspace";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("updates a local page and freezes the verdict without counting cleanup as a check", () => {
	vi.useFakeTimers();
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const progress = dashboard("Round 3");
	const file = paths(progress.run).report.replace(/\.json$/, ".html");
	const read = () => readFileSync(file, "utf8");
	const baseline: Result = { feature: "player.sound", check: "volume", engine: "chromium", status: "pass" };
	const survived: Result = {
		...baseline,
		status: "fail",
		mutation: "test",
		reason: "Survived: <script>alert(1)</script>",
	};
	const cleanup: Result = {
		...baseline,
		feature: "verification",
		check: "cleanup",
		status: "blocked",
		reason: "EBUSY",
	};
	try {
		expect(log).toHaveBeenCalledWith("Media progress", expect.stringContaining(progress.run));
		progress.plan([
			{ name: "chromium", count: 1 },
			{ name: "Mutations", count: 2 },
		]);
		progress.show("Mutation · next", [baseline, cleanup, survived]);
		vi.advanceTimersByTime(2000);
		expect(read()).toContain('http-equiv="refresh"');
		expect(read()).toContain("2 / 3 completed · 1 remaining");
		expect(read()).toContain("Mutation · next");
		expect(read()).toContain("1 survived");
		expect(read()).toContain("EBUSY");
		expect(read()).not.toContain("<script>");
		expect(read()).toContain("&lt;script&gt;");
		progress.finish("fail", [baseline, cleanup, survived, { ...baseline, mutation: "caught" }]);
		const final = read();
		expect(final).toContain("100%");
		expect(final).toContain("1 caught");
		expect(final).toContain("<h1>FAIL</h1>");
		expect(final).not.toContain('http-equiv="refresh"');
		vi.advanceTimersByTime(5000);
		expect(read()).toBe(final);
	} finally {
		progress.finish("blocked", [], "test cleanup");
		rmSync(file, { force: true });
	}
});
