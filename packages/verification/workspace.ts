import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const directory = import.meta.dirname;
export const root = resolve(directory, "../..");
export const runs = join(root, ".scratch/verification/runs");
export const newId = () => randomBytes(10).toString("hex");
export function paths(id: string) {
	if (!/^[a-f0-9]{20}$/.test(id)) throw Error("Invalid run or session ID");
	const temporary = join(tmpdir(), `media-${id}`);
	return { temporary, socket: join(temporary, "control"), report: join(runs, `${id}.json`) };
}
export function save(id: string, report: unknown) {
	mkdirSync(runs, { recursive: true, mode: 0o700 });
	const target = paths(id).report;
	writeReport(target, `${JSON.stringify(report, null, 2)}\n`);
}

export function writeReport(target: string, contents: string) {
	const staging = target + newId();
	try {
		writeFileSync(staging, contents, { mode: 0o600, flag: "wx" });
		renameSync(staging, target);
	} catch (error) {
		try {
			rmSync(staging, { force: true });
		} catch {
			/* Preserve the original write error. */
		}
		throw error;
	}
}
export const git = (...args: string[]) =>
	execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
export const hasLocalChanges = (worktree = root) =>
	!!git("-C", worktree, "status", "--porcelain", "--untracked-files=all");
export function revision() {
	const hash = createHash("sha256");
	const files = git(
		"ls-files",
		"-co",
		"--exclude-standard",
		"-z",
		"--",
		"packages",
		"package.json",
		"pnpm-lock.yaml",
		"pnpm-workspace.yaml",
	);
	for (const file of files.split("\0").filter(Boolean).sort()) {
		const target = join(root, file);
		hash.update(file).update("\0");
		if (existsSync(target)) hash.update(readFileSync(target));
		hash.update("\0");
	}
	return { commit: git("rev-parse", "HEAD").trim(), dirty: hasLocalChanges(), source: hash.digest("hex") };
}
export type Status = "pass" | "fail" | "partial" | "blocked";
export function overall(statuses: Status[]): Status {
	if (statuses.includes("fail")) return "fail";
	if (statuses.every((status) => status === "blocked")) return "blocked";
	return statuses.every((status) => status === "pass") ? "pass" : "partial";
}
export const engines = ["chromium", "firefox", "webkit"] as const;
export type Engine = (typeof engines)[number];
export type Profile = "quick" | "standard" | "deep";
export type Result = {
	feature: string;
	engine: Engine | "vitest";
	check: string;
	status: Status;
	reason?: string;
	values?: unknown;
	mutation?: string;
	assertion?: string;
};
export function message(error: unknown) {
	return String(error).replaceAll(root, ".").split("\n").slice(0, 5).join(" ").slice(0, 500);
}
