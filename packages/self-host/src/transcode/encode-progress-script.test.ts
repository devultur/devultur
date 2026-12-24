/// <reference types="node" />
// How far the encode is, from what ffmpeg leaves written. The functions run for real, with `sh`.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { encodeProgressFunction, encodeProgressSetup } from "./encode-progress-script";

/** What the shell prints, one string a line. `/tmp` is a folder of its own. */
function runShell(...lines: string[]): string[] {
	const workdir = mkdtempSync(`${tmpdir()}/encode-progress-`);
	try {
		const script = ["set -e", ...lines].join("\n").replaceAll("/tmp/", `${workdir}/`);
		return execFileSync("sh", ["-c", script], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
	} finally {
		rmSync(workdir, { recursive: true, force: true });
	}
}

/** The percentages that a 40 s encode reports. `written`: shell that leaves what ffmpeg wrote before each report. */
function percentages(...written: string[]): number[] {
	const events = runShell(
		'send_event() { echo "$1"; }',
		"DURATION=40",
		encodeProgressFunction("v1"),
		...written.flatMap((line) => [line, "report_encode_progress"]),
	);
	return events.map((event) => {
		const { currentSegment, ...rest } = JSON.parse(event) as { currentSegment: number };
		expect(rest).toEqual({ event: "transcode.progress", videoId: "v1", totalSegments: 100, phase: "encoding" });
		return currentSegment;
	});
}

const framesAt = (...times: number[]) => `printf '%s\\n' ${times.join(" ")} >> /tmp/encoded-at`;
const progressOf = (microseconds: string) => `echo "out_time_us=${microseconds}" >> /tmp/ffmpeg_progress`;

describe("report_encode_progress", () => {
	it("says how much of the video has its frames encoded", () => {
		expect(percentages(framesAt(0, 0.04, 4), framesAt(12.6), framesAt(39.96))).toEqual([10, 31, 99]);
	});

	it("only reports when it's further than the last time", () => {
		expect(percentages(":", framesAt(0.04), framesAt(10), ":", framesAt(9.96), framesAt(20))).toEqual([25, 50]);
	});

	it("goes by ffmpeg's own progress when that's all there is", () => {
		expect(percentages(progressOf("N/A"), progressOf("4000000"), progressOf("30000000"))).toEqual([10, 75]);
	});

	it("doesn't take the end of a storyboard's sheet for the video's", () => {
		expect(percentages(progressOf("200000000"))).toEqual([]);
	});
});

describe("the options that make ffmpeg write when each frame is", () => {
	const optionsWith = (help: string) =>
		runShell(`ffmpeg() { echo "${help}"; }`, ...encodeProgressSetup(), 'echo "[$ENCODED_AT_ARGS]"').at(-1);

	it("are used when it has them", () => {
		const help =
			"-stats_enc_post_fmt[:<stream_spec>] <format_string>  format of the stats written with -stats_enc_post";
		expect(optionsWith(help)).toMatch(/^\[-stats_enc_post:v:0 \S+\/encoded-at -stats_enc_post_fmt:v:0 \{t\}\]$/);
	});

	it("aren't with an ffmpeg that would refuse to start with them", () => {
		expect(optionsWith("-stats_period time  set the period")).toBe("[]");
	});
});
