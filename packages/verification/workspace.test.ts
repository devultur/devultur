import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { hasLocalChanges } from "./workspace";

it("includes new sources even if git status hides untracked files", () => {
	const cwd = mkdtempSync(join(tmpdir(), "verify-media-status-"));
	const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
	try {
		git("init", "-q");
		git("config", "--local", "status.showUntrackedFiles", "no");
		expect(hasLocalChanges(cwd)).toBe(false);
		writeFileSync(join(cwd, "new-source.ts"), "export const enabled = true;");
		expect(git("status", "--porcelain")).toBe("");
		expect(hasLocalChanges(cwd)).toBe(true);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});
