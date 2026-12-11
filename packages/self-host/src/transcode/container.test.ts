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
	const promise = new Promise<void>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

function fakeObject() {
	const exit = deferred();
	const container = {
		running: false,
		images: { transcode: "registry.cloudflare.com/acct/transcode:abc" },
		start: vi.fn(() => {
			container.running = true;
		}),
		monitor: vi.fn(() => exit.promise),
		destroy: vi.fn(async () => {}),
	};
	const storage = { setAlarm: vi.fn(async (_at: number) => {}) };
	const object = new TranscodeContainer({ container, storage } as never, {} as never);
	const stop = async () => {
		container.running = false;
		exit.resolve();
		await vi.advanceTimersByTimeAsync(0);
	};
	return { object, container, storage, stop };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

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
});
