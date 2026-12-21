import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { dashboard } from "./progress";
import * as workspace from "./workspace";
import { directory, paths, type Result } from "./workspace";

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
		expect(read()).toContain("location.reload()");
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
		expect(final).not.toContain("location.reload()");
		vi.advanceTimersByTime(5000);
		expect(read()).toBe(final);
	} finally {
		progress.finish("blocked", [], "test cleanup");
		rmSync(file, { force: true });
	}
});

it.each(["SIGINT", "SIGTERM"] as const)("shows a live oracle and freezes on %s", async (signal) => {
	const child = spawn(process.execPath, ["--import", "tsx", "cli.ts", "oracles", "--challenge", "--json"], {
		cwd: directory,
	});
	const exit = once(child, "close");
	let stderr = "";
	child.stderr.setEncoding("utf8").on("data", (chunk) => {
		stderr += chunk;
	});
	let file = "";
	try {
		await vi.waitFor(
			() => {
				const url = stderr.match(/Media progress (file:[^\n]+)/)?.[1];
				if (!url) throw Error("Waiting for progress URL");
				file = fileURLToPath(url.trim());
				const html = readFileSync(file, "utf8");
				expect(html).toContain("<h1>Reach oracle</h1>");
				expect(html).toContain("location.reload()");
			},
			{ timeout: 10000, interval: 30 },
		);
		child.kill(signal);
		expect((await exit)[0]).toBe(130);
		const html = readFileSync(file, "utf8");
		expect(html).toContain("INTERRUPTED");
		expect(html).not.toContain("location.reload()");
	} finally {
		if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
		if (file) rmSync(file, { force: true });
	}
}, 15000);

it("keeps completed checks and their issues when saving the report fails", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const page = dashboard("Round 3");
	const file = paths(page.run).report.replace(/\.json$/, ".html");
	page.plan([{ name: "webkit", count: 2 }]);
	page.show("Saving round evidence", [
		{ engine: "webkit", feature: "player.sound", check: "volume", status: "pass" },
		{ engine: "webkit", feature: "player.sound", check: "mute", status: "fail", reason: "Muted unexpectedly" },
	]);
	page.finish("blocked", undefined, "ENOSPC");
	try {
		const html = readFileSync(file, "utf8");
		expect(html).toContain("2 / 2 completed");
		expect(html).toContain("Muted unexpectedly");
		expect(html).toContain("ENOSPC");
		expect(html).toContain("BLOCKED");
		expect(html).not.toContain("Results JSON");
	} finally {
		rmSync(file, { force: true });
	}
});

it("recovers after a missed update and includes the last check during cleanup", () => {
	vi.useFakeTimers();
	vi.spyOn(console, "error").mockImplementation(() => {});
	const write = vi.spyOn(workspace, "writeReport");
	const page = dashboard("Round");
	const file = paths(page.run).report.replace(/\.json$/, ".html");
	const rows: Result[] = [];
	try {
		page.plan([{ name: "webkit", count: 1 }]);
		page.show("Starting webkit", () => rows);
		write.mockImplementationOnce(() => {
			throw Error("ENOSPC");
		});
		vi.advanceTimersByTime(1000);
		rows.push({ engine: "webkit", feature: "player.sound", check: "mute", status: "pass" });
		page.show("Closing webkit", () => rows);
		rows.push({ engine: "webkit", feature: "verification", check: "cleanup", status: "blocked", reason: "EBUSY" });
		vi.advanceTimersByTime(1000);
		const html = readFileSync(file, "utf8");
		expect(html).toContain("1 / 1 completed");
		expect(html).toContain("EBUSY");
		expect(html).toContain("No recent updates");
	} finally {
		page.finish("blocked", rows, "Cleanup failed");
		rmSync(file, { force: true });
	}
});
