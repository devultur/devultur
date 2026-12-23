/// <reference types="node" />
// The length a job reports for files whose header is missing or wrong, with real ffmpeg: it has to be what the ladder that
// comes out lasts. Opt-in (`FFMPEG_SMOKE=1`) like ffmpeg.smoke.test.ts.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runJob } from "./job-test-harness";

const isEnabled = process.env.FFMPEG_SMOKE === "1";

/** 10 seconds with a single keyframe, so cutting it without encoding it again leaves packets that aren't shown. */
const CLIP = [
	...["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=10:duration=10", "-f", "lavfi", "-i", "sine=duration=10"],
	...["-c:v", "libx264", "-preset", "ultrafast", "-g", "100", "-c:a", "aac"],
];

/** Rewrites the header of an MP4 to say it lasts one second. Its packets stay as they were. */
function withForgedLength(mp4: Buffer): Buffer {
	const forged = Buffer.from(mp4);
	for (const [box, durationAt] of [["mvhd", 20] as const, ["mdhd", 20] as const, ["tkhd", 24] as const]) {
		for (let start = forged.indexOf(box); start >= 0; start = forged.indexOf(box, start + 1)) {
			const unitsPerSecond = box === "tkhd" ? 1000 : forged.readUInt32BE(start + 16);
			forged.writeUInt32BE(unitsPerSecond, start + durationAt);
		}
	}
	return forged;
}

describe.skipIf(!isEnabled)("the length of a source whose header is missing or wrong (real encode)", () => {
	let workdir = "";

	const run = (args: string[]) => execFileSync("ffmpeg", ["-v", "error", ...args], { maxBuffer: 64 * 1024 * 1024 });
	/** ffmpeg can't go back in a pipe to write the length in the header. */
	const piped = (format: string) => run([...CLIP, "-f", format, "pipe:1"]);
	const clip = () => readFileSync(`${workdir}/clip.mp4`);

	function trimmed(): Buffer {
		run(["-ss", "6", "-i", `${workdir}/clip.mp4`, "-c", "copy", `${workdir}/trimmed.mp4`]);
		return readFileSync(`${workdir}/trimmed.mp4`);
	}

	function joined(): Buffer {
		const recording = piped("mpegts");
		return Buffer.concat([recording, recording, recording]);
	}

	beforeAll(() => {
		workdir = mkdtempSync(`${tmpdir()}/devultur-duration-smoke-`);
		run([...CLIP, `${workdir}/clip.mp4`]);
	});

	afterAll(() => {
		if (workdir) rmSync(workdir, { recursive: true, force: true });
	});

	const STREAMED = { STREAM_ABOVE_BYTES: "1" };

	it.each([
		{ source: "a normal file", seconds: 10, read: clip, env: {} },
		{ source: "a recording without a length", seconds: 10, read: () => piped("matroska"), env: {} },
		{ source: "a streamed recording without a length", seconds: 10, read: () => piped("matroska"), env: STREAMED },
		{ source: "three recordings joined in a file", seconds: 30, read: joined, env: {} },
		{ source: "a header that says one second", seconds: 10, read: () => withForgedLength(clip()), env: {} },
		{ source: "a cut that kept what was before it", seconds: 4, read: trimmed, env: {} },
	])("$source: $seconds s", async ({ seconds, read, env }) => {
		const tools = "sleep() { command sleep 0.2; }";
		const { events, terminal, uploaded } = await runJob({ source: read(), hasRealTools: true, tools, env });

		expect(terminal).toMatchObject([{ event: "transcode.complete" }]);
		const [, playlist = ""] = [...uploaded].find(([path]) => /^hls\/\d+p\.m3u8$/.test(path)) ?? [];
		const segmentSeconds = [...playlist.matchAll(/^#EXTINF:([\d.]+)/gm)].map(([, length]) => Number(length));
		expect(segmentSeconds.reduce((total, length) => total + length, 0)).toBeCloseTo(seconds, 0);
		expect(events.find(({ event }) => event === "transcode.started")?.duration).toBeCloseTo(seconds, 0);
		expect(terminal[0]?.duration).toBeCloseTo(seconds, 0);
	}, 60_000);
});
