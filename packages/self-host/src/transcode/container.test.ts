// The Durable Object's alarm loop keeps it, and so its container, alive for the whole job (cloudflare.ts holdAwake).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { containerRunOf, holdAwake, KEEP_AWAKE_SLICE_MS } from "./cloudflare";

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
		expect(storage.setAlarm).toHaveBeenCalled();
		storage.setAlarm.mockClear();
		await expect(object.launch({ env: {}, instance: "standard-4" })).resolves.toEqual({ alreadyRunning: true });
		expect(storage.setAlarm).not.toHaveBeenCalled();
	});

	it("re-arms the alarm every slice while the encode runs and stops once the container exits", async () => {
		const { object, storage, stop } = fakeObject();
		await object.launch({ env: {}, instance: "standard-4" });
		storage.setAlarm.mockClear();

		for (let slice = 0; slice < 3; slice++) {
			const alarm = object.alarm();
			await vi.advanceTimersByTimeAsync(KEEP_AWAKE_SLICE_MS);
			await alarm;
		}
		expect(storage.setAlarm).toHaveBeenCalledTimes(3);

		const lastAlarm = object.alarm();
		await stop();
		await lastAlarm;
		await object.alarm();
		expect(storage.setAlarm).toHaveBeenCalledTimes(3);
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

	it("takes launches one at a time: the last one stays, and no two containers run at once", async () => {
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p"));
		container.destroy.mockImplementation(async () => {
			await new Promise((resolve) => setTimeout(resolve, 100));
			container.running = false;
		});
		const launched = Promise.all([object.launch(launchOf("1080p")), object.launch(launchOf("4k"))]);
		await vi.waitFor(() => expect(container.destroy).toHaveBeenCalledTimes(1));
		await vi.advanceTimersByTimeAsync(100);
		await vi.waitFor(() => expect(container.destroy).toHaveBeenCalledTimes(2));
		await vi.advanceTimersByTimeAsync(100);
		await expect(launched).resolves.toEqual([{ alreadyRunning: false }, { alreadyRunning: false }]);
		expect(container.start.mock.calls.map(([{ env }]) => env.TRANSCODE_SCRIPT_B64)).toEqual(["720p", "1080p", "4k"]);
	});

	it("tells another original of the same video apart by its version, not by the rest of the ticket", async () => {
		const ticketOf = (raw: string, jti: string) => `h.${btoa(JSON.stringify({ raw, jti }))}.s`;
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p", ticketOf("v1", "a")));
		await expect(object.launch(launchOf("720p", ticketOf("v1", "b")))).resolves.toEqual({
			alreadyRunning: true,
			ticket: ticketOf("v1", "a"),
		});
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

	it("doesn't make the next request wait for the app to answer the report of the old run", async () => {
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p"));
		container.start.mockImplementationOnce(() => {
			throw new Error("no capacity");
		});
		vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
		await expect(object.launch(launchOf("1080p"))).rejects.toThrow("no capacity");
		await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
		await expect(object.launch(launchOf("1080p"))).resolves.toEqual({ alreadyRunning: false });
	});

	it("keeps an alarm while a run whose container is gone is being replaced", async () => {
		const { object, container, storage, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		container.destroy.mockImplementationOnce(() => new Promise(() => {}));
		void object.launch(launchOf("1080p")).catch(() => {});
		await vi.waitFor(() => expect(container.destroy).toHaveBeenCalled());
		const alarm = object.alarm();
		storage.setAlarm.mockClear();
		await stop(crash(137));
		await alarm;
		expect(storage.setAlarm).toHaveBeenCalledTimes(1);
	});

	it("starts the same request again when the run in progress already ended, once its container exits", async () => {
		const { object, container, stop } = fakeObject();
		await object.launch(launchOf("720p", "first"));
		await object.ended("another", false);
		await expect(object.launch(launchOf("720p"))).resolves.toEqual({ alreadyRunning: true, ticket: "first" });
		await object.ended("first", false);
		let isLaunched = false;
		const launched = object.launch(launchOf("720p", "second")).finally(() => {
			isLaunched = true;
		});
		// What the launch does before it waits takes real time.
		await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
		await vi.advanceTimersByTimeAsync(1000);
		expect(isLaunched).toBe(false);
		await stop(crash(1));
		await expect(launched).resolves.toEqual({ alreadyRunning: false });
		expect(container.start).toHaveBeenCalledTimes(2);
		expect(container.destroy).not.toHaveBeenCalled();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("stops a container that waits for the answer of the app that is asking", async () => {
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p", "first"));
		await object.ended("first", false);
		const launched = object.launch(launchOf("720p", "second"));
		await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
		await vi.advanceTimersByTimeAsync(2000);
		await expect(launched).resolves.toEqual({ alreadyRunning: false });
		expect(container.destroy).toHaveBeenCalledTimes(1);
	});

	it.each([
		["received", 1, 0],
		["received", 137, 1],
		["received", 255, 1],
		["handled", 137, 0],
		["handled", 255, 0],
	])("once the Worker %s its end, an exit %i is reported %i times", async (what, exitCode, times) => {
		const { object, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		await object.ended("720p", what === "handled");
		await stop(crash(exitCode));
		// Not yet: the Worker may be telling the app right now.
		expect(fetch).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(fetch).toHaveBeenCalledTimes(times);
	});

	it("reports with the secret of the launch, which the callback checks", async () => {
		const { object, stop } = fakeObject();
		const { instance, env } = launchOf("720p");
		await object.launch({ instance, env: { ...env, CALLBACK_SECRET: "launch" } });
		await stop(crash(137));
		expect(reports()[0]?.headers.Authorization).toBe("Bearer launch");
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
		["is gone", 1],
		["crashes later", 1],
		["had been stopped", 1],
		["ends well", 0],
	])("after a restart, a container that %s is reported %i times", async (what, times) => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p"));
		if (what === "had been stopped") {
			container.destroy.mockImplementationOnce(() => new Promise(() => {}));
			void object.launch(launchOf("1080p")).catch(() => {});
			await vi.waitFor(() => expect(container.destroy).toHaveBeenCalled());
		}
		// Whoever watches it now sees a container that was stopped exit without an error.
		container.monitor.mockImplementationOnce(async () => {
			container.running = false;
			if (what === "crashes later") throw crash(137);
		});
		if (what === "is gone") container.running = false;
		await boot().alarm();
		expect(fetch).toHaveBeenCalledTimes(times);
	});

	it("after a restart, says nothing of a run whose end the Worker handled", async () => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p"));
		await boot().ended("720p", true);
		container.running = false;
		await boot().alarm();
		expect(fetch).not.toHaveBeenCalled();
	});

	it("after a restart, reports again a failure that may not have reached the app", async () => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p"));
		await boot().ended("720p", false);
		container.running = false;
		const alarm = boot().alarm();
		await vi.advanceTimersByTimeAsync(10_000);
		await alarm;
		expect(fetch).toHaveBeenCalledTimes(1);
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

	it("answers 503 to a replacement while the old container is still on, and starts the next request", async () => {
		const { object, container, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		container.destroy.mockImplementation(() => new Promise(() => {}));
		const refused = expect(object.launch(launchOf("1080p"))).rejects.toThrow("didn't stop");
		await vi.waitFor(() => expect(container.destroy).toHaveBeenCalledTimes(1));
		await vi.advanceTimersByTimeAsync(10_000);
		await refused;
		// Also the request it had been converting: that run is on its way out.
		const again = object.launch(launchOf("720p", "again"));
		await vi.waitFor(() => expect(container.destroy).toHaveBeenCalledTimes(2));
		container.destroy.mockResolvedValue(undefined);
		await stop(crash(137));
		await vi.advanceTimersByTimeAsync(10_000);
		await expect(again).resolves.toEqual({ alreadyRunning: false });
	});

	it("says nothing more of a run that had reported its failure, when the next one can't start", async () => {
		const { object, container, saved } = fakeObject();
		await object.launch(launchOf("720p", "first"));
		await object.ended("first", true);
		container.start.mockImplementationOnce(() => {
			throw new Error("no capacity");
		});
		const refused = expect(object.launch(launchOf("720p", "second"))).rejects.toThrow("no capacity");
		await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
		await vi.advanceTimersByTimeAsync(2000);
		await refused;
		expect(fetch).not.toHaveBeenCalled();
		expect(saved.size).toBe(0);
	});

	it("forgets a run that had ended when stopping its container fails, so that no alarm goes on for it", async () => {
		const { object, container, saved, stop } = fakeObject();
		await object.launch(launchOf("720p", "first"));
		await object.ended("first", true);
		container.destroy.mockImplementationOnce(async () => {
			await stop();
			throw new Error("not running");
		});
		const refused = expect(object.launch(launchOf("720p", "second"))).rejects.toThrow("not running");
		await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
		await vi.advanceTimersByTimeAsync(2000);
		await refused;
		expect(saved.size).toBe(0);
	});

	it("goes on with a report that the Worker refused when the next run can't start, but not for ever", async () => {
		const { object, container, saved, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		container.start.mockImplementation(() => {
			throw new Error("invalid instance");
		});
		vi.mocked(fetch).mockImplementationOnce(async () => new Response(null, { status: 500 }));
		vi.mocked(fetch).mockImplementation(async () => {
			await object.ended("720p", false);
			// The app asks again from its webhook, always.
			await object.launch(launchOf("720p", "again")).catch(() => {});
			await object.ended("720p", true);
			return new Response("ok");
		});
		await stop(crash(137));
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		await expect(object.launch(launchOf("720p", "next"))).rejects.toThrow("invalid instance");
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
		// The first report, cut short, doesn't forget the run that the second one is still telling.
		expect(saved.size).toBe(1);
		for (let second = 0; second < 20; second++) {
			await vi.advanceTimersByTimeAsync(1000);
			// A launch computes a real digest, which takes real time.
			await containerRunOf({});
		}
		expect(fetch).toHaveBeenCalledTimes(2);
		expect(saved.size).toBe(0);
	});

	it("doesn't report for ever when nobody says that the end was handled, and the app always asks again", async () => {
		const { object, container, saved, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		container.start.mockImplementation(() => {
			throw new Error("invalid instance");
		});
		// A Worker that wraps the binding without `ended`.
		vi.mocked(fetch).mockImplementation(async () => {
			await object.launch(launchOf("720p", "again")).catch(() => {});
			return new Response("ok");
		});
		await stop(crash(137));
		for (let second = 0; second < 30; second++) {
			await vi.advanceTimersByTimeAsync(1000);
			await containerRunOf({});
		}
		expect(fetch).toHaveBeenCalledTimes(5);
		expect(saved.size).toBe(0);
	});

	it("goes on with the end of the old run when its report is refused and the next requests can't start either", async () => {
		const { object, container } = fakeObject();
		await object.launch(launchOf("720p"));
		container.start.mockImplementation(() => {
			throw new Error("no image");
		});
		vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 500 }));
		await expect(object.launch(launchOf("1080p"))).rejects.toThrow("no image");
		await expect(object.launch(launchOf("4k"))).rejects.toThrow("no image");
		await vi.advanceTimersByTimeAsync(10_000);
		expect(reports().map(({ headers }) => headers["X-Devultur-Job"])).toEqual(["720p", "720p"]);
	});

	it("keeps the run in progress when an older request gets here after it", async () => {
		const ticketOf = (iat: number) => `h.${btoa(JSON.stringify({ iat }))}.s`;
		const { object, container } = fakeObject();
		await object.launch(launchOf("1080p", ticketOf(28)));
		await expect(object.launch(launchOf("720p", ticketOf(27)))).resolves.toEqual({
			alreadyRunning: true,
			ticket: ticketOf(28),
		});
		await expect(object.launch(launchOf("720p", ticketOf(28)))).resolves.toEqual({ alreadyRunning: false });
		expect(container.start).toHaveBeenCalledTimes(2);
	});

	it("starts the same request again after a restart too, when the run in progress already ended", async () => {
		const { object, boot, container } = fakeObject();
		await object.launch(launchOf("720p", "first"));
		await object.ended("first", false);
		const launched = boot().launch(launchOf("720p", "second"));
		await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
		await vi.advanceTimersByTimeAsync(2000);
		await expect(launched).resolves.toEqual({ alreadyRunning: false });
		expect(container.start).toHaveBeenCalledTimes(2);
	});

	it("says nothing of a crash while the Worker tells the app how that run ended", async () => {
		const { object, saved, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		await object.ended("720p", false);
		await stop(crash(137));
		await vi.advanceTimersByTimeAsync(3000);
		await object.ended("720p", true);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(fetch).not.toHaveBeenCalled();
		expect(saved.size).toBe(0);
	});

	it("stops insisting on a crash once another run took over", async () => {
		const { object, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));
		await stop(crash(137));
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		await object.launch(launchOf("1080p"));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("leaves the report to the instance that took over: an evicted one loses its storage", async () => {
		const { object, storage, stop } = fakeObject();
		await object.launch(launchOf("720p"));
		storage.get = async () => {
			throw new Error("This Durable Object was replaced");
		};
		const alarm = expect(object.alarm()).rejects.toThrow("replaced");
		await stop(crash());
		await alarm;
		expect(fetch).not.toHaveBeenCalled();
	});

	it("doesn't wait for the inactivity timeout to be set", async () => {
		const { object, container } = fakeObject();
		container.setInactivityTimeout.mockImplementation(() => new Promise(() => {}));
		await expect(object.launch(launchOf("720p"))).resolves.toEqual({ alreadyRunning: false });
	});

	it("takes another key of the original, or another security of the resource, for another work", async () => {
		const { env } = launchOf("720p");
		const workOf = async (more: Record<string, string>) => (await containerRunOf({ ...env, ...more })).work;
		const other = [{ INPUT_KEY: "public/video/vid1/raw.mp4" }, { RESOURCE_SECURITY: '{"encrypt":true}' }];
		expect(new Set(await Promise.all([{}, ...other].map(workOf))).size).toBe(3);
	});
});
