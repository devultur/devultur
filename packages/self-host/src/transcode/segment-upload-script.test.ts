import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { SEGMENT_SIZES_FILE, segmentUploadFunction } from "./segment-upload-script";
import { retryFunction } from "./upload-script";

// Segments uploaded during the encode: every complete `*.ts` goes up, has its size recorded and leaves the disk; a
// segment still being written (`.ts.tmp`) and the playlists wait. `curl` is a shell function that logs its target.

let workdir = "";

afterEach(() => {
	if (workdir) rmSync(workdir, { recursive: true, force: true });
});

function runUpload({ curlExitCode = 0, writesUntilFull = 100 } = {}) {
	workdir = mkdtempSync(`${tmpdir()}/segments-`);
	mkdirSync(`${workdir}/output`);
	writeFileSync(`${workdir}/output/720p_000.ts`, "x".repeat(300));
	writeFileSync(`${workdir}/output/720p_001.ts`, "x".repeat(500));
	writeFileSync(`${workdir}/output/720p_002.ts.tmp`, "x".repeat(10));
	writeFileSync(`${workdir}/output/720p.m3u8`, "#EXTM3U");
	const script = [
		"set -e",
		'WORKER_URL="https://worker.test"',
		`curl() { for arg in "$@"; do case "$arg" in https://*) echo "$arg" >> /tmp/curl.log ;; esac; done; return ${curlExitCode}; }`,
		// The disk has room for so many writes.
		`dd() { WRITES=$((WRITES + 1)); [ "$WRITES" -le ${writesUntilFull} ]; }`,
		"sleep() { :; }",
		retryFunction(),
		segmentUploadFunction("private/video/v1/hls/"),
		"STAGE=encoding",
		'upload_ready_segments || echo "FAILED $STAGE"',
	]
		.join("\n")
		.replaceAll("/tmp/", `${workdir}/`);
	const output = execFileSync("sh", ["-c", script], { encoding: "utf8" });
	const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
	return {
		output,
		uploaded: read(`${workdir}/curl.log`).trim().split("\n").filter(Boolean),
		sizes: read(SEGMENT_SIZES_FILE.replace("/tmp/", `${workdir}/`)),
		remaining: ["720p_000.ts", "720p_001.ts", "720p_002.ts.tmp", "720p.m3u8"].filter((name) =>
			existsSync(`${workdir}/output/${name}`),
		),
	};
}

describe("upload_ready_segments", () => {
	it("uploads every complete segment, records its size and deletes it", () => {
		const result = runUpload();
		expect(result.uploaded).toEqual([
			"https://worker.test/v1/upload/private/video/v1/hls/720p_000.ts",
			"https://worker.test/v1/upload/private/video/v1/hls/720p_001.ts",
		]);
		expect(result.sizes).toBe("720p_000.ts 300\n720p_001.ts 500\n");
		expect(result.remaining).toEqual(["720p_002.ts.tmp", "720p.m3u8"]);
	});

	it("on a failed upload, keeps the segment and reports the uploading stage", () => {
		const result = runUpload({ curlExitCode: 22 });
		expect(result.output).toContain("FAILED uploading");
		expect(result.sizes).toBe("");
		expect(result.remaining).toContain("720p_000.ts");
	});

	it("stops before it makes room when the disk filled up while it uploaded: that segment may be the one cut", () => {
		const result = runUpload({ writesUntilFull: 2 });
		expect(result.output).toContain("FAILED writing to a full disk");
		expect(result.sizes).toBe("720p_000.ts 300\n");
		expect(result.remaining).toContain("720p_001.ts");
	});
});
