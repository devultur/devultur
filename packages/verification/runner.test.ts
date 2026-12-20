import type { Browser } from "playwright";
import { afterEach, expect, it, vi } from "vitest";
import { checks, runBrowser } from "./runner";
import * as server from "./server";
import { overall } from "./workspace";

afterEach(() => vi.restoreAllMocks());

it.each([
	"server",
	"browser",
	"context",
])("retains measurements and a failed assertion if %s cleanup fails", async (resource) => {
	const close = (name: string) =>
		vi.fn(async () => {
			if (name === resource) throw Error("EBUSY");
		});
	const closeServer = close("server");
	const closeBrowser = close("browser");
	const closeContext = close("context");
	const browser = {
		newContext: async () => ({
			newPage: async () => ({ on: vi.fn(), setDefaultTimeout: vi.fn() }),
			close: closeContext,
		}),
		close: closeBrowser,
	};
	vi.spyOn(server, "startBrowser").mockResolvedValue(browser as unknown as Browser);
	vi.spyOn(server, "serve").mockResolvedValue({ close: closeServer, isApplied: () => true });
	vi.spyOn(checks.layout!, "run")
		.mockImplementationOnce(async ({ verify }) => verify("bounds", { width: 0 }, false))
		.mockImplementationOnce(async ({ verify }) => verify("bounds", { width: 100 }, true));
	const job = { feature: "player.layout", check: "layout", engine: "chromium", profile: "standard" } as const;
	const progress: number[] = [];
	const results = await runBrowser([job, job], undefined, (active, completed) => {
		if (active) expect(active).toEqual(job);
		progress.push(completed.length);
	});
	expect(progress).toEqual([0, 1, 2]);
	expect(results[0]).toMatchObject({
		status: "fail",
		assertion: "bounds",
		values: [{ name: "bounds", details: { width: 0 } }],
	});
	expect(results[1]).toMatchObject({ status: "pass", values: [{ name: "bounds", details: { width: 100 } }] });
	expect(results[2]).toMatchObject({ check: "cleanup", status: "blocked", reason: expect.stringContaining("EBUSY") });
	expect(overall(results.map((item) => item.status))).toBe("fail");
	expect(closeServer).toHaveBeenCalledOnce();
	expect(closeBrowser).toHaveBeenCalledOnce();
	expect(closeContext).toHaveBeenCalledTimes(2);
});
