import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openFileBlob } from "./file-blob";

const FOUR_GIB = 4 * 1024 ** 3;

let directory: string;

beforeEach(async () => {
	directory = await mkdtemp(join(tmpdir(), "devultur-file-blob-"));
});

afterEach(async () => {
	await rm(directory, { recursive: true, force: true });
});

describe("openFileBlob", () => {
	it("keeps the real size of a file over 4 GiB and reads its slices from disk", async () => {
		// Sparse: 4 GiB + 64 bytes on paper, a few bytes on disk. `fs.openAsBlob` reports it as 64 bytes.
		const filePath = join(directory, "large.bin");
		const handle = await open(filePath, "w");
		await handle.write("head", 0);
		await handle.write("tail of the file", FOUR_GIB + 48);
		await handle.close();

		const blob = await openFileBlob(filePath, "application/zip");

		expect(blob.size).toBe(FOUR_GIB + 64);
		expect(blob.type).toBe("application/zip");
		expect(await blob.slice(0, 4).text()).toBe("head");
		expect(await blob.slice(FOUR_GIB + 48, FOUR_GIB + 64).text()).toBe("tail of the file");
		expect(blob.slice(FOUR_GIB + 60, FOUR_GIB + 1000).size).toBe(4);
	});

	it("is the plain fs.openAsBlob Blob for a smaller file", async () => {
		const filePath = join(directory, "small.bin");
		await writeFile(filePath, "institution export package");

		const blob = await openFileBlob(filePath, "application/zip");

		expect(blob).toBeInstanceOf(Blob);
		expect(await blob.text()).toBe("institution export package");
	});
});
