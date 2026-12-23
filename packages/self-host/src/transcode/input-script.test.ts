import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { DOWNLOAD_HEADROOM, INPUT_ARGS, inputScript } from "./input-script";
import { retryFunction } from "./upload-script";

// Where the source comes from: downloaded when the disk has room for it (× DOWNLOAD_HEADROOM), otherwise streamed
// from the worker. `curl` and `df` are shell functions standing in for the real ones.

let workdir = "";

afterEach(() => {
	if (workdir) rmSync(workdir, { recursive: true, force: true });
});

interface Scenario {
	/** What the HEAD answers: a Content-Length, or nothing (refused, no header). */
	headContentLength?: number;
	freeKilobytes: number;
	/** `STREAM_ABOVE_BYTES` in the job env (from the Worker's `TRANSCODE_STREAM_ABOVE_BYTES`). */
	streamAboveBytes?: string;
}

function runInput(scenario: Scenario) {
	workdir = mkdtempSync(`${tmpdir()}/input-`);
	const head = scenario.headContentLength === undefined ? "" : `Content-Length: ${scenario.headContentLength}\\r`;
	const script = [
		"set -e",
		'WORKER_URL="https://worker.test"; INPUT_KEY="private/video/v1/raw.mp4"; DOWNLOAD_TOKEN="tok"',
		`STREAM_ABOVE_BYTES="${scenario.streamAboveBytes ?? ""}"`,
		// HEAD (-I) prints the headers; a download (-o) writes the file.
		`curl() { case " $* " in *" -I "*) printf 'HTTP/1.1 200 OK\\r\\n${head}\\n' ;; *" -o "*) echo source > /tmp/input ;; esac; }`,
		`df() { printf 'Filesystem 1024-blocks Used Available Capacity Mounted\\nroot 1 1 ${scenario.freeKilobytes} 1%% /\\n'; }`,
		retryFunction(),
		...inputScript(),
		'echo "INPUT_URL=$INPUT_URL"',
	]
		.join("\n")
		.replaceAll("/tmp/", `${workdir}/`);
	const output = execFileSync("sh", ["-c", script], { encoding: "utf8" });
	const inputUrl = output.match(/^INPUT_URL=(.*)$/m)?.[1] ?? "";
	return { inputUrl, isDownloaded: existsSync(`${workdir}/input`) };
}

describe("inputScript", () => {
	it("streams a source that doesn't fit the disk with headroom", () => {
		const freeKilobytes = 1_000_000;
		const tooBig = Math.floor((freeKilobytes * 1024) / DOWNLOAD_HEADROOM) + 1;
		expect(runInput({ headContentLength: tooBig, freeKilobytes })).toEqual({
			inputUrl: "https://worker.test/v1/media/private/video/v1/raw.mp4",
			isDownloaded: false,
		});
	});

	it("downloads a source that fits", () => {
		const freeKilobytes = 1_000_000;
		const fits = Math.floor((freeKilobytes * 1024) / DOWNLOAD_HEADROOM);
		expect(runInput({ headContentLength: fits, freeKilobytes })).toEqual({ inputUrl: "", isDownloaded: true });
	});

	it("downloads, as before, when the size is unknown", () => {
		expect(runInput({ freeKilobytes: 10 })).toEqual({ inputUrl: "", isDownloaded: true });
	});

	it("streams a source above STREAM_ABOVE_BYTES even when it fits the disk", () => {
		const roomy = { freeKilobytes: 1_000_000 };
		expect(runInput({ ...roomy, headContentLength: 5001, streamAboveBytes: "5000" }).isDownloaded).toBe(false);
		expect(runInput({ ...roomy, headContentLength: 5000, streamAboveBytes: "5000" }).isDownloaded).toBe(true);
	});

	it("ignores a STREAM_ABOVE_BYTES that isn't a number", () => {
		expect(runInput({ freeKilobytes: 1_000_000, headContentLength: 5001, streamAboveBytes: "5k" }).isDownloaded).toBe(
			true,
		);
	});
});

describe("INPUT_ARGS", () => {
	const argsWith = (inputUrl: string) =>
		execFileSync(
			"sh",
			["-c", `DOWNLOAD_TOKEN="a b"; INPUT_URL="${inputUrl}"; set -- ${INPUT_ARGS}; printf '[%s]' "$@"`],
			{ encoding: "utf8" },
		);

	it("is the downloaded file when nothing is streamed", () => {
		expect(argsWith("")).toBe("[-i][/tmp/input]");
	});

	it("streams with reconnects and the token as ONE header argument, never in the URL", () => {
		expect(argsWith("https://worker.test/v1/media/raw.mp4")).toBe(
			"[-reconnect][1][-reconnect_on_network_error][1][-reconnect_on_http_error][429,5xx][-reconnect_delay_max][30][-rw_timeout][60000000][-headers][Authorization: Bearer a b][-i][https://worker.test/v1/media/raw.mp4]",
		);
	});
});
