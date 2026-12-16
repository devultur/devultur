import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { expect, it, onTestFinished, vi } from "vitest";
import { closeServer } from "./server";

it.each([false, true])("releases transforms from every Vite environment (shutdown failure: %s)", async (shouldFail) => {
	const root = mkdtempSync(join(tmpdir(), "media-shutdown-"));
	onTestFinished(() => rmSync(root, { force: true, recursive: true }));
	writeFileSync(join(root, "fixture.ts"), "export const value: number = 42");
	const server = await createServer({
		root,
		configFile: false,
		envFile: false,
		server: { middlewareMode: true, hmr: false, watch: null },
		optimizeDeps: { noDiscovery: true },
	});
	const modules = [];
	try {
		for (const environment of Object.values(server.environments)) {
			await environment.transformRequest("/fixture.ts");
			const node = await environment.moduleGraph.getModuleByUrl("/fixture.ts");
			expect(node?.transformResult?.code).toContain("42");
			modules.push(node);
		}
	} finally {
		if (shouldFail) {
			const close = server.close.bind(server);
			vi.spyOn(server, "close").mockImplementationOnce(async () => {
				await close();
				throw Error("shutdown failed");
			});
			await expect(closeServer(server)).rejects.toThrow("shutdown failed");
		} else {
			await closeServer(server);
		}
	}
	expect(modules.length).toBeGreaterThan(1);
	for (const node of modules) expect(node?.transformResult).toBeNull();
});
