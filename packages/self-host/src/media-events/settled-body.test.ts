import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settledBody } from "./settled-body";

const CHUNK = new Uint8Array(1000).fill(7);

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

/** A body of `chunks` chunks that says how many were read, and whether it was cancelled. */
function source(chunks: number, failsAt?: number) {
	const cancel = vi.fn();
	let read = 0;
	const body = new ReadableStream<Uint8Array>(
		{
			pull(controller) {
				if (read === failsAt) return controller.error(new Error("R2 cut the read"));
				if (read === chunks) return controller.close();
				read += 1;
				controller.enqueue(CHUNK);
			},
			cancel,
		},
		{ highWaterMark: 0 },
	);
	return { body, cancel, readChunks: () => read };
}

describe.each([
	["counted", undefined],
	["too large to count", 1],
])("a body %s", (_name, maxCountedBytes) => {
	const isCounted = maxCountedBytes === undefined;

	it("goes out as it was, and says that all of it did", async () => {
		const { body, settled } = settledBody(source(5).body, { length: 5000, isFromR2: true, maxCountedBytes });
		const bytes = new Uint8Array(await new Response(body).arrayBuffer());

		expect(bytes).toHaveLength(5000);
		expect(bytes.every((byte) => byte === 7)).toBe(true);
		expect(await settled).toEqual({ isComplete: true, bytesSent: 5000 });
	});

	it("says it was cut when the client leaves, and stops reading the file", async () => {
		const file = source(100);
		const { body, settled } = settledBody(file.body, { length: 100_000, isFromR2: true, maxCountedBytes });
		const reader = body.getReader();
		await reader.read();
		await reader.read();
		await reader.cancel("client left");

		const outcome = await settled;
		expect(outcome.isComplete).toBe(false);
		expect(file.cancel).toHaveBeenCalledOnce();
		expect(file.readChunks()).toBeLessThan(10);
		if (!isCounted) expect(outcome).not.toHaveProperty("bytesSent");
		if (isCounted) expect(outcome.bytesSent).toBe(file.readChunks() * 1000);
	});

	it("says it was cut when the file can't be read to the end", async () => {
		const { body, settled } = settledBody(source(5, 2).body, { length: 5000, isFromR2: true, maxCountedBytes });

		await expect(new Response(body).arrayBuffer()).rejects.toThrow();
		expect(await settled).toMatchObject({ isComplete: false, ...(isCounted ? { bytesSent: 2000 } : {}) });
	});

	it("says it was cut when the file is shorter than promised", async () => {
		const { body, settled } = settledBody(source(3).body, { length: 5000, isFromR2: true, maxCountedBytes });

		await expect(new Response(body).arrayBuffer()).rejects.toThrow();
		expect(await settled).toMatchObject({ isComplete: false, ...(isCounted ? { bytesSent: 3000 } : {}) });
	});
});

it("a body that JavaScript made is counted at any size: Workers can't pipe it into another of their streams", async () => {
	const decrypted = source(5).body;
	const pipeTo = vi.spyOn(decrypted, "pipeTo").mockRejectedValue(new Error("pipeTo() is not implemented"));
	const { body, settled } = settledBody(decrypted, { length: 5000, isFromR2: false, maxCountedBytes: 1 });

	expect((await new Response(body).arrayBuffer()).byteLength).toBe(5000);
	expect(await settled).toEqual({ isComplete: true, bytesSent: 5000 });
	expect(pipeTo).not.toHaveBeenCalled();
});
