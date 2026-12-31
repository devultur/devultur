// The Durable Object's alarm loop keeps it, and so its container, alive for the whole job (cloudflare.ts holdAwake).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdAwake, KEEP_AWAKE_SLICE_MS } from "./cloudflare";

vi.mock("cloudflare:workers", () => ({
	DurableObject: class {
		constructor(
			public ctx: unknown,
			public env: unknown,
		) {}
	},
}));

const { TranscodeContainer } = await import("./container");

function deferred() {
	let resolve = () => {};
	let reject = (_error: unknown) => {};
	const promise = new Promise<void>((done, fail) => {
		resolve = done;
		reject = fail;
	});
	promise.catch(() => {});
	return { promise, resolve, reject };
}

const launchOf = (preset: string, ticket = preset) => ({
	instance: "standard-4",
	env: {
		VIDEO_ID: "vid1",
		INPUT_KEY: "private/video/vid1/raw.mp4",
		TRANSCODE_SCRIPT_B64: preset,
		JOB_TICKET: ticket,
		CALLBACK_URL: "https://w/cb",
		CALLBACK_SECRET: "cb",
	},
});
const crash = (exitCode?: number) => Object.assign(new Error("host 10.0.0.7 evicted account abc"), { exitCode });

function fakeObject() {
	let exit = deferred();
	const saved = new Map<string, unknown>();
	const container = {
		running: false,
		images: { transcode: "registry.cloudflare.com/acct/transcode:abc" },
		start: vi.fn((_options: { env: Record<string, string> }) => {
			exit = deferred();
			container.running = true;
		}),
		monitor: vi.fn(() => exit.promise),
		destroy: vi.fn(async (error?: unknown) => void leave(error)),
		setInactivityTimeout: vi.fn(async () => {}),
	};
	const storage = {
		setAlarm: vi.fn(async (_at: number) => {}),
		get: async (key: string) => structuredClone(saved.get(key)),
		put: async (key: string, value: unknown) => void saved.set(key, structuredClone(value)),
		delete: async (key: string) => saved.delete(key),
	};
	/** The object again, after the runtime restarted it. */
	const boot = () => new TranscodeContainer({ container, storage } as never, { TRANSCODE_WEBHOOK_SECRET: "cb" });
	function leave(error?: unknown) {
		container.running = false;
		if (error) exit.reject(error);
		else exit.resolve();
	}
	const stop = async (error?: unknown) => {
		leave(error);
		await vi.advanceTimersByTimeAsync(0);
	};
	return { object: boot(), boot, container, storage, saved, stop };
}

function reports() {
	return vi.mocked(fetch).mock.calls.map(([url, init]) => ({
		url,
		headers: init?.headers as Record<string, string>,
		body: JSON.parse(String(init?.body)),
	}));
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response("ok")),
	);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("holdAwake", () => {
	it("holds for a slice and asks for another while the container runs", async () => {
		const held = holdAwake({ running: true }, new Promise(() => {}), 1000);
		await vi.advanceTimersByTimeAsync(1000);
		await expect(held).resolves.toBe(true);
	});

	it("lets go as soon as the container exits", async () => {
		const exit = deferred();
		const held = holdAwake({ running: true }, exit.promise, 1000);
		exit.resolve();
		await expect(held).resolves.toBe(false);
	});

	it("asks for no other slice when the container stopped at the end of this one", async () => {
		const held = holdAwake({ running: false }, new Promise(() => {}), 1000);
		await vi.advanceTimersByTimeAsync(1000);
		await expect(held).resolves.toBe(false);
	});
});

describe("TranscodeContainer", () => {
	it("schedules the keep-awake alarm when it starts a container, not when one is already running", async () => {
		const { object, storage } = fakeObject();
		await object.launch({ env: {}, instance: "standard-4" });
		expect(storage.setAlarm).toHaveBeenCalledTimes(1);
		await expect(object.launch({ env: {}, instance: "standard-4" })).resolves.toEqual({ alreadyRunning: true });
		expect(storage.setAlarm).toHaveBeenCalledTimes(1);
	});

	it("re-arms the alarm every slice while the encode runs and stops once the container exits", async () => {
		const { object, storage, stop } = fakeObject();
		await object.launch({ env: {}, instance: "standard-4" });

		for (let slice = 0; slice < 3; slice++) {
			const alarm = object.alarm();
			await vi.advanceTimersByTimeAsync(KEEP_AWAKE_SLICE_MS);
			await alarm;
		}
		expect(storage.setAlarm).toHaveBeenCalledTimes(4);

		const lastAlarm = object.alarm();
		await stop();
		await lastAlarm;
		expect(storage.setAlarm).toHaveBeenCalledTimes(4);
		await object.alarm();
		expect(storage.setAlarm).toHaveBeenCalledTimes(4);
	});

	it("still holds the object awake after a restart lost the exit it was watching", async () => {
		const { object, container, storage } = fakeObject();
		container.running = true;
		const alarm = object.alarm();
		await vi.advanceTimersByTimeAsync(KEEP_AWAKE_SLICE_MS);
		await alarm;
		expect(container.monitor).toHaveBeenCalledTimes(1);
		expect(storage.setAlarm).toHaveBeenCalledTimes(1);
	});

	it("replaces the run in progress with a request for something else, and says nothing of the old one", async () => {
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p"));
		await expect(object.launch(launchOf("1080p"))).resolves.toEqual({ alreadyRunning: false });
		expect(container.destroy).toHaveBeenCalledTimes(1);
		expect(container.start).toHaveBeenCalledTimes(2);
		expect(container.start.mock.lastCall?.[0].env.TRANSCODE_SCRIPT_B64).toBe("1080p");
		await vi.advanceTimersByTimeAsync(0);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("tells another original of the same video apart by its version, not by the rest of the ticket", async () => {
		const ticketOf = (raw: string, jti: string) => `h.${btoa(JSON.stringify({ raw, jti }))}.s`;
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p", ticketOf("v1", "a")));
		await expect(object.launch(launchOf("720p", ticketOf("v1", "b")))).resolves.toEqual({ alreadyRunning: true });
		await expect(object.launch(launchOf("720p", ticketOf("v2", "c")))).resolves.toEqual({ alreadyRunning: false });
		expect(container.start).toHaveBeenCalledTimes(2);
	});

	it("reports the old run when it was stopped and the new one can't start", async () => {
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p"));
		container.start.mockImplementationOnce(() => {
			throw new Error("no capacity");
		});
		await expect(object.launch(launchOf("1080p"))).rejects.toThrow("no capacity");
		expect(reports()).toMatchObject([{ headers: { "X-Devultur-Job": "720p" }, body: { event: "transcode.failed" } }]);
	});

	it("reports the old run after a restart too, when nothing took its place", async () => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p"));
		vi.mocked(fetch).mockImplementationOnce(() => new Promise(() => {}));
		container.start.mockImplementationOnce(() => {
			throw new Error("no capacity");
		});
		void object.launch(launchOf("1080p")).catch(() => {});
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		await boot().alarm();
		expect(reports().map(({ headers }) => headers["X-Devultur-Job"])).toEqual(["720p", "720p"]);
	});

	it("reports a run that crashed while it was being replaced, when the object restarts before the new one starts", async () => {
		const { object, boot, container, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		container.destroy.mockImplementationOnce(() => new Promise(() => {}));
		void object.launch(launchOf("1080p")).catch(() => {});
		await vi.waitFor(() => expect(container.destroy).toHaveBeenCalled());
		await stop(crash(137));
		await boot().alarm();
		expect(reports()).toMatchObject([{ headers: { "X-Devultur-Job": "720p" } }]);
	});

	it("reports nothing of a run that never started: whoever asked for it got the error", async () => {
		const { object, boot, container } = fakeObject();
		container.start.mockImplementationOnce(() => {
			throw new Error("no capacity");
		});
		await expect(object.launch(launchOf("720p"))).rejects.toThrow("no capacity");
		await boot().alarm();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("gives up on a container that doesn't stop, reports its run once and keeps no second one", async () => {
		const { object, container, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		container.destroy.mockImplementation(() => new Promise(() => {}));
		const launched = object.launch(launchOf("1080p"));
		const refused = expect(launched).rejects.toThrow("didn't stop");
		await vi.waitFor(() => expect(container.destroy).toHaveBeenCalled());
		await vi.advanceTimersByTimeAsync(10_000);
		await refused;
		await stop(crash(137));
		expect(container.start).toHaveBeenCalledTimes(1);
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("starts the same request again when the run in progress already ended, once its container exits", async () => {
		const { object, container, stop } = fakeObject();
		await object.launch(launchOf("720p", "first"));
		await object.ended("another");
		await expect(object.launch(launchOf("720p"))).resolves.toEqual({ alreadyRunning: true });
		await object.ended("first");
		const launched = object.launch(launchOf("720p", "second"));
		await vi.advanceTimersByTimeAsync(1000);
		await stop(crash(1));
		await expect(launched).resolves.toEqual({ alreadyRunning: false });
		expect(container.start).toHaveBeenCalledTimes(2);
		expect(container.destroy).not.toHaveBeenCalled();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("reports a crash the script couldn't, with nothing of the runtime's error in it", async () => {
		const { object, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		await stop(crash());
		expect(reports()).toEqual([
			{
				url: "https://w/cb",
				headers: { "Content-Type": "application/json", Authorization: "Bearer cb", "X-Devultur-Job": "720p" },
				body: {
					event: "transcode.failed",
					videoId: "vid1",
					error: "transcode container stopped (unexpectedly)",
					reason: "internal",
					retriable: true,
				},
			},
		]);
	});

	it.each([
		["the script reported it", 1],
		["it went well", 0],
	])("reports nothing when %s", async (_name, exitCode) => {
		const { object, saved, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		await stop(exitCode ? crash(exitCode) : undefined);
		expect(fetch).not.toHaveBeenCalled();
		expect(saved.size).toBe(0);
	});

	it("insists on a crash report that the Worker didn't take", async () => {
		const { object, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		vi.mocked(fetch)
			.mockRejectedValueOnce(new Error("down"))
			.mockResolvedValueOnce(new Response(null, { status: 503 }));
		await stop(crash(137));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(fetch).toHaveBeenCalledTimes(3);
	});

	it.each([
		"is gone",
		"crashes later",
		"had been stopped",
	])("after a restart, reports the run of a container that %s", async (what) => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p"));
		container.monitor.mockReturnValueOnce(what === "crashes later" ? Promise.reject(crash(137)) : Promise.resolve());
		if (what === "is gone") container.running = false;
		// The object before is gone: only the new one may report.
		vi.mocked(fetch).mockClear();
		await boot().alarm();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("after a restart, says nothing of a run that the Worker knows ended", async () => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p"));
		await boot().ended("720p");
		container.running = false;
		await boot().alarm();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("stores no secret", async () => {
		const { object, saved } = fakeObject();
		await object.launch(launchOf("720p"));
		expect(Object.keys(saved.get("run") as object).sort()).toEqual(["callbackUrl", "ticket", "videoId", "work"]);
	});

	it("keeps the container for a while without the object, and again after a restart", async () => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p"));
		expect(container.setInactivityTimeout).toHaveBeenCalledExactlyOnceWith(600_000);
		void boot().alarm();
		await vi.waitFor(() => expect(container.setInactivityTimeout).toHaveBeenCalledTimes(2));
	});
});
