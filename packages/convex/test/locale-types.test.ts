import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { expect, it } from "vitest";

// Resolve both published entries with only this package's declared dependencies.
it("type-checks the built Spanish locales without skipping declarations", () => {
	const compiler = createRequire(import.meta.url).resolve("typescript/bin/tsc");
	const files = ["es", "es-formal"].map((locale) => join(import.meta.dirname, "../dist/locales", `${locale}.d.ts`));
	const result = spawnSync(
		process.execPath,
		[
			compiler,
			"--noEmit",
			"--strict",
			"--skipLibCheck",
			"false",
			"--target",
			"es2022",
			"--module",
			"esnext",
			"--moduleResolution",
			"bundler",
			"--types",
			"react",
			...files,
		],
		{ cwd: join(import.meta.dirname, ".."), encoding: "utf8" },
	);
	expect(result.status, result.stdout + result.stderr).toBe(0);
}, 30000);
