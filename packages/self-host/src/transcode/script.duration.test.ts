/// <reference types="node" />
// The length a job reports, which is what an app charges and allows by. A header can leave it out or lie.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { measureFunction } from "./duration-script";
import { packets, runJob } from "./job-test-harness";

let workdir = "";

afterEach(() => {
	if (workdir) rmSync(workdir, { recursive: true, force: true });
});

/** Runs `measure_source` on what ffmpeg lists. */
function measure(listing: string): string {
	workdir = mkdtempSync(`${tmpdir()}/measure-`);
	const ffmpeg = `ffmpeg() { printf '%s' '${listing}'; }`;
	const script = `${ffmpeg}\n${measureFunction({ stripAudio: false })}\nmeasure_source; printf %s "$MEASURED"`;
	return execFileSync("sh", ["-c", script.replaceAll("/tmp/", `${workdir}/`)], { encoding: "utf8" });
}

describe("measure_source", () => {
	it("says when the video and the audio end, each by its own clock", () => {
		const listing = [
			...["#software: Lavf60.16.100", "#tb 0: 1/12800", "#codec_id 0: h264", "#tb 1: 1/44100"],
			"0,      -1024,          0,      512,     4588, 0xe90a8c30",
			"1,          0,          0,     1024,      211, 0x4cd966b3",
			// Shown before the next one, which is decoded first.
			"0,     511488,     511488,      512,      962, 0x42dbe637, F=0x0",
			"0,     510976,     510976,      512,      783, 0xf3e37aef, F=0x10",
			"1,    2204000,    2204000,     1000,      195, 0x8913600c",
		];
		expect(measure(`${listing.join("\n")}\n`)).toBe("40.000 50.000");
	});

	it("leaves out what the file cut from the video", () => {
		const cut = [4, 5, "C", 14].map((flags, index) => `0, ${5 + index}, ${5 + index}, 1, 100, 0x0, F=0x${flags}\n`);
		expect(measure(packets(5) + cut.join(""))).toBe("5.000 0.000");
	});

	it("skips a packet without a time", () => {
		expect(measure(`${packets(5)}0, -9223372036854775808, -9223372036854775808, 1, 100, 0x0\n`)).toBe("5.000 0.000");
	});

	it("only looks at what the job encodes: the first video, and the first audio unless the plan strips it", () => {
		expect(measureFunction({ stripAudio: false })).toContain('-map 0:V:0 -map "0:a:0?" ');
		expect(measureFunction({ stripAudio: true })).toContain("-map 0:V:0 -c copy");
	});
});

const STREAMED = { STREAM_ABOVE_BYTES: "1" };

/** The lengths a job reports when it starts and when it ends. */
async function durationsOf(env: Record<string, string>) {
	const { events, terminal } = await runJob({ env });
	const started = events.find(({ event }) => event === "transcode.started");
	return [started?.duration, terminal[0]?.event === "transcode.complete" ? terminal[0].duration : terminal[0]];
}

describe.concurrent("the length a job reports", () => {
	it("is the header's when the packets agree, or have no times", async () => {
		expect(await durationsOf({ FAKE_HEADER: "10.5", FAKE_PACKETS: packets(10) })).toEqual([10.5, 10.5]);
		expect(await durationsOf({ FAKE_HEADER: "10.5" })).toEqual([10.5, 10.5]);
	});

	it.each([
		["says less", "1.0"],
		["says more", "3600"],
		["doesn't say", "N/A"],
		["is empty", ""],
	])("is the packets' when the header %s", async (_name, header) => {
		const env = { FAKE_HEADER: header, FAKE_PACKETS: packets(40), FAKE_ENCODED: "40.040" };
		expect(await durationsOf(env)).toEqual([40, 40]);
	});

	it("is the header's for a streamed source, which measuring would download again", async () => {
		const env = { ...STREAMED, FAKE_HEADER: "40", FAKE_PACKETS: packets(20), FAKE_ENCODED: "40.040" };
		expect(await durationsOf(env)).toEqual([40, 40]);
	});

	it("is the packets' for a streamed source whose header doesn't say", async () => {
		const env = { ...STREAMED, FAKE_HEADER: "N/A", FAKE_PACKETS: packets(40), FAKE_ENCODED: "40.040" };
		expect(await durationsOf(env)).toEqual([40, 40]);
	});

	it("ends up being what came out", async () => {
		const env = { FAKE_HEADER: "40", FAKE_PACKETS: packets(40), FAKE_ENCODED: "25" };
		expect(await durationsOf(env)).toEqual([40, 25]);
		expect(await durationsOf({ ...STREAMED, FAKE_HEADER: "1", FAKE_ENCODED: "25" })).toEqual([1, 25]);
	});

	it("is that of the longest output, whatever ffmpeg says of its progress", async () => {
		// The output that ended first, or the sheet of the storyboard, which would last 200 seconds.
		for (const FAKE_OUT_TIME_US of ["40000", "200000000"]) {
			expect(await durationsOf({ FAKE_ENCODED: "10", FAKE_OUT_TIME_US })).toEqual([10, 10]);
			expect(await durationsOf({ FAKE_ENCODED: "4", FAKE_MP4: "10", FAKE_OUT_TIME_US })).toEqual([10, 10]);
		}
	});

	it("counts the audio that goes on after the video, which a playlist doesn't", async () => {
		const env = { FAKE_HEADER: "40", FAKE_PACKETS: packets(10) + packets(40, { stream: 1 }), FAKE_ENCODED: "10" };
		expect(await durationsOf(env)).toEqual([40, 40]);
		// Nobody had measured this one.
		expect(await durationsOf({ ...env, ...STREAMED })).toEqual([40, 40]);
	});

	it("makes the source invalid when nothing says it", async () => {
		const failed = expect.objectContaining({ event: "transcode.failed", reason: "invalid_input", retriable: false });
		expect(await durationsOf({ FAKE_HEADER: "N/A" })).toEqual([undefined, failed]);
	});
});

// ffmpeg warns of each cut, and then says if a read ended in an error.
const CUT = "[http @ 0x1] Will reconnect at 84330962 in 0 second(s), error=I/O error.";
const REFUSED = "[http @ 0x1] HTTP error 503 Service Unavailable";
const GAVE_UP = "[in#0/mov,mp4 @ 0x2] Error during demuxing: Input/output error";
/** How ffmpeg 6.0 and older say it. */
const GAVE_UP_BEFORE = "http://127.0.0.1:1/v1/media/private/video/v1/raw/clip.mp4: Input/output error";

describe.concurrent("an encode whose source ends early, although ffmpeg exits with 0", () => {
	it.each([
		["stopped arriving", CUT, GAVE_UP],
		["was refused", REFUSED, GAVE_UP],
		["stopped arriving, with an old ffmpeg", CUT, GAVE_UP_BEFORE],
	])("is worth another try when it %s, even near its end", async (_name, warning, error) => {
		const env = { ...STREAMED, FAKE_LOG: `${warning}\n${error}`, FAKE_HEADER: "40", FAKE_ENCODED: "39.9" };
		const { terminal, uploaded } = await runJob({ env });
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "internal", retriable: true }]);
		expect(terminal[0]?.error).toContain("at downloading");
		expect([...uploaded.keys()].filter((path) => !path.endsWith(".ts"))).toEqual([]);
	});

	it.each([
		["was refused", REFUSED],
		["was cut", CUT],
	])("is worth another try when ffmpeg only says that a request %s, and it ends before the source", async (_name, log) => {
		// One second less, as the last fragment that a browser recorded.
		const env = { ...STREAMED, FAKE_LOG: log, FAKE_HEADER: "40", FAKE_ENCODED: "39" };
		const lost = [{ event: "transcode.failed", reason: "internal", retriable: true }];
		expect((await runJob({ env: { ...env, FAKE_PACKETS: packets(40) } })).terminal).toMatchObject(lost);
		// The second read had trouble too, and also ended early.
		const again = { ...env, FAKE_PACKETS: packets(39), FAKE_MEASURE_LOG: log };
		expect((await runJob({ env: again })).terminal).toMatchObject(lost);
		// Nothing came out.
		const { terminal } = await runJob({ env: { ...env, FAKE_ENCODED: "", FAKE_MP4: "N/A" } });
		expect(terminal).toMatchObject(lost);
	});

	it("is worth another try when it stopped arriving while it was measured", async () => {
		const env = { FAKE_HEADER: "N/A", FAKE_PACKETS: packets(20), FAKE_MEASURE_LOG: `${CUT}\n${GAVE_UP}` };
		const { terminal, events } = await runJob({ env: { ...STREAMED, ...env } });
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "internal", retriable: true }]);
		expect(events.some(({ event }) => event === "transcode.started")).toBe(false);
	});

	it("is fine when the source came back, whatever its header said", async () => {
		const env = { ...STREAMED, FAKE_LOG: `${CUT}\n${CUT}` };
		expect(await durationsOf({ ...env, FAKE_HEADER: "40", FAKE_ENCODED: "39.9" })).toEqual([40, 40]);
		expect(await durationsOf({ ...env, FAKE_HEADER: "1020", FAKE_ENCODED: "40" })).toEqual([1020, 40]);
		const whole = { FAKE_HEADER: "1020", FAKE_PACKETS: packets(40), FAKE_ENCODED: "39.9" };
		expect(await durationsOf({ ...env, ...whole })).toEqual([1020, 39.9]);
	});

	it("is fine when the file itself ends there", async () => {
		const log = "[in#0/mov,mp4 @ 0x2] Error during demuxing: Invalid data found when processing input";
		const env = { FAKE_LOG: log, FAKE_MEASURE_LOG: log, FAKE_HEADER: "40", FAKE_ENCODED: "20.3" };
		expect(await durationsOf({ ...env, FAKE_PACKETS: packets(20) })).toEqual([20, 20]);
		expect(await durationsOf({ ...env, ...STREAMED })).toEqual([40, 20.3]);
	});

	it("isn't when there was nothing to encode", async () => {
		const { terminal } = await runJob({ env: { FAKE_ENCODED: "", FAKE_MP4: "N/A", FAKE_OUT_TIME_US: "N/A" } });
		expect(terminal).toMatchObject([{ reason: "unsupported_codec", retriable: false }]);
	});
});
