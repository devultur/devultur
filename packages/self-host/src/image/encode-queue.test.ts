import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { inTurn, MAX_ABANDONED_MS } from "./encode-queue";

const never = () => new Promise<never>(() => {});
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const nextTick = () => new Promise((resolve) => setImmediate(resolve));

// Each test starts long after the one before: whatever that one left in the queue is stale.
let startsAt = Date.now();
beforeEach(() => {
	startsAt += 10 * MAX_ABANDONED_MS;
	vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: startsAt });
});
afterEach(() => vi.useRealTimers());

it("runs one encode at a time, in order, and goes on after one fails", async () => {
	const log: string[] = [];
	const encode = (name: string) => async () => {
		log.push(`${name} begins`);
		await Promise.resolve();
		log.push(`${name} ends`);
		if (name === "b") throw new Error("codec");
		return name;
	};
	const results = await Promise.allSettled([inTurn(encode("a")), inTurn(encode("b")), inTurn(encode("c"))]);
	expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
	expect(log).toEqual(["a begins", "a ends", "b begins", "b ends", "c begins", "c ends"]);
});

it("starts another queue when a turn was lost with its visitor", async () => {
	void inTurn(never);
	void inTurn(async () => "behind it");
	later(MAX_ABANDONED_MS);
	expect(await inTurn(async () => "encoded")).toBe("encoded");
});

it("doesn't leave anyone waiting behind a lost turn, nor encodes for who gave up", async () => {
	const ends: Array<() => void> = [];
	void inTurn(() => new Promise<void>((resolve) => void ends.push(resolve)));
	const encode = vi.fn(async () => "encoded");
	const waiting = inTurn(encode).catch((error: Error) => error.message);
	await vi.advanceTimersByTimeAsync(MAX_ABANDONED_MS);
	expect(await waiting).toBe("its turn to encode never came");
	ends[0]?.();
	await vi.advanceTimersByTimeAsync(0);
	expect(encode).not.toHaveBeenCalled();
	expect(vi.getTimerCount()).toBe(0);
});

it("keeps a long queue in one line while its turns go on", async () => {
	const ends: Array<() => void> = [];
	const encode = () => new Promise<void>((resolve) => void ends.push(resolve));
	const waiting = [inTurn(encode), inTurn(encode), inTurn(encode)];
	for (const [position] of waiting.entries()) {
		await vi.waitFor(() => expect(ends).toHaveLength(position + 1));
		later(MAX_ABANDONED_MS * 0.6);
		const last = vi.fn(async () => {});
		void inTurn(last);
		await nextTick();
		expect(last).not.toHaveBeenCalled();
		ends[position]?.();
		await waiting[position];
	}
});
