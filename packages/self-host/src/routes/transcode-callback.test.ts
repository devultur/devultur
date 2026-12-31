// The runner's callback: it goes on without the runner, and it tells the container's object how its run ended.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KvPrefix } from "../helpers";
import { createWorker } from "../index";
import { jobReport, WORKER_SECRETS, withWorkerAuth } from "../plugins/worker-secret-auth-test-env";
import { JOB_TICKET_HEADER, signJobTicket } from "../transcode/job-ticket";
import { clientWebhookKvKey } from "./webhooks";

const APP = "https://app.example.com/hooks";
beforeEach(() => {
	for (const method of ["error", "warn", "info", "log"] as const)
		vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function setup(stub: object) {
	const entries = new Map<string, string>([[clientWebhookKvKey("vid1"), APP]]);
	const env = {
		...WORKER_SECRETS,
		TRANSCODE_RUNNER: "cloudflare",
		DELIVERY_SIGN_SECRET: "delivery",
		TRANSCODE_CONTAINER: { idFromName: (name: string) => name, get: () => stub },
		MEDIA_KV: {
			get: async (key: string, type?: string) => {
				const value = entries.get(key) ?? null;
				return value !== null && type === "json" ? JSON.parse(value) : value;
			},
			put: async (key: string, value: string) => void entries.set(key, value),
		},
		MEDIA_BUCKET: { head: async () => null, list: async () => ({ objects: [] }) },
	};
	const app = createWorker();
	const heard: string[] = [];
	let answer = () => {};
	const answered = new Promise<void>((resolve) => {
		answer = resolve;
	});
	vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
		heard.push((JSON.parse(String(init.body)) as { event: string }).event);
		await answered;
		return new Response(null, { status: 204 });
	});
	const kept: Promise<unknown>[] = [];
	const report = async (event: string, ticket?: string) =>
		app.request(
			"https://media.example/v1/webhooks/transcode",
			withWorkerAuth({
				...(await jobReport({ videoId: "vid1", event }, "delivery")),
				...(ticket ? { headers: { [JOB_TICKET_HEADER]: ticket } } : {}),
			}),
			env as never,
			{ waitUntil: (task: Promise<unknown>) => void kept.push(task) } as never,
		);
	return { report, heard, answer, kept, env, entries };
}

it("hands the whole callback to the runtime, until the app answered", async () => {
	const { report, heard, answer, kept } = setup({ ended: async () => {} });
	const response = report("transcode.failed");
	await vi.waitFor(() => expect(heard).toEqual(["transcode.failed"]));
	let isDone = false;
	void Promise.all(kept).then(() => {
		isDone = true;
	});
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(kept.length).toBeGreaterThan(0);
	expect(isDone).toBe(false);
	answer();
	expect((await response).status).toBe(200);
	await vi.waitFor(() => expect(isDone).toBe(true));
});

it.each([
	["a wrapper with only launch and cancel", {}],
	[
		"a class of another version, through the runtime's stub (any method looks like a function)",
		{
			ended: async () => {
				throw new TypeError('The RPC receiver does not implement the method "ended".');
			},
		},
	],
])("tells the app with %s", async (_name, stub) => {
	const { report, heard, answer } = setup(stub);
	answer();
	expect((await report("transcode.complete")).status).toBe(200);
	expect(heard).toEqual(["transcode.complete"]);
});

it("tells the object that a run ended before the app hears of it, and that it was handled after", async () => {
	const order: string[] = [];
	const { report, heard, answer } = setup({
		ended: async (_ticket: string, isHandled: boolean) => void order.push(`${isHandled} ${heard.length}`),
	});
	answer();
	for (const event of ["transcode.started", "transcode.complete", "transcode.failed"]) await report(event);
	expect(heard).toEqual(["transcode.started", "transcode.complete", "transcode.failed"]);
	expect(order).toEqual(["false 1", "true 2", "false 2", "true 3"]);
});

it("says that a failure was handled when it's ignored, because that run had completed", async () => {
	const ended = vi.fn(async (_ticket: string, _isHandled: boolean) => {});
	const { report, heard, answer, entries } = setup({ ended });
	answer();
	const { ticket, run } = await signJobTicket("delivery", { videoId: "vid1" });
	const record = { status: "completed", jobRef: "cf-vid1", run, completedRun: run, updatedAt: 0 };
	entries.set(`${KvPrefix.TRANSCODE_STATUS}:vid1`, JSON.stringify(record));
	expect((await report("transcode.failed", ticket)).status).toBe(200);
	expect(heard).toEqual([]);
	expect(ended.mock.calls).toEqual([
		[ticket, false],
		[ticket, true],
	]);
});

it("doesn't say that an end was handled when the Worker failed", async () => {
	const ended = vi.fn(async (_ticket: string, _isHandled: boolean) => {});
	const { report, env } = setup({ ended });
	env.MEDIA_KV.get = async () => {
		throw new Error("KV is down");
	};
	expect((await report("transcode.failed")).status).toBe(500);
	expect(ended.mock.calls.map(([, isHandled]) => isHandled)).not.toContain(true);
});

it("tells the object again when it restarted during the call", async () => {
	const ended = vi.fn(async () => {});
	ended.mockRejectedValueOnce(new Error("Durable Object reset because its code was updated."));
	const { report, answer } = setup({ ended });
	answer();
	await report("transcode.failed");
	expect(ended.mock.calls).toHaveLength(3);
});
