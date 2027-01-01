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

	const run = (args: string[]) =>
		execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { maxBuffer: 64 * 1024 * 1024 });
	/** ffmpeg can't go back in a pipe to write the length in the header. */
	const piped = (format: string) => run([...CLIP, "-f", format, "pipe:1"]);
	const clip = () => readFileSync(`${workdir}/clip.mp4`);

	function trimmed(): Buffer {
		run(["-ss", "6", "-i", `${workdir}/clip.mp4`, "-c", "copy", `${workdir}/trimmed.mp4`]);
		return readFileSync(`${workdir}/trimmed.mp4`);
	}

	/** What comes out has to last as long as the first video and the first audio, wherever they start. */
	function withLateVideo(): Buffer {
		run([
			...["-f", "lavfi", "-i", "sine=duration=3", "-itsoffset", "8", "-i", `${workdir}/clip.mp4`],
			...["-map", "0:a", "-map", "1:v", "-c:v", "copy", `${workdir}/late.mkv`],
		]);
		return readFileSync(`${workdir}/late.mkv`);
	}

	function withLongerSecondAudio(): Buffer {
		run([
			...["-i", `${workdir}/clip.mp4`, "-f", "lavfi", "-i", "sine=duration=60"],
			...["-map", "0", "-map", "1:a", "-c:v", "copy", `${workdir}/two-audios.mp4`],
		]);
		return readFileSync(`${workdir}/two-audios.mp4`);
	}

	/** With a second audio in a codec that ffmpeg doesn't know, as some phones record it. */
	function withUnknownSecondAudio(): Buffer {
		const source = withLongerSecondAudio();
		source.write("apac", source.lastIndexOf("mp4a"));
		source.write("dapa", source.lastIndexOf("esds"));
		return source;
	}

	/** Some streams of the clip and a cover image, which is the stream `coverIndex` of the file. */
	function withCover(streams: string, coverIndex: number): Buffer {
		run(["-f", "lavfi", "-i", "testsrc2=size=64x64", "-frames:v", "1", `${workdir}/cover.png`]);
		run([
			...["-i", `${workdir}/clip.mp4`, "-i", `${workdir}/cover.png`, "-map", streams, "-map", "1", "-c", "copy"],
			...[`-disposition:${coverIndex}`, "attached_pic", `${workdir}/cover.mp4`],
		]);
		return readFileSync(`${workdir}/cover.mp4`);
	}

	/** Without sound, which would say how long it is. The tags of an MP4 can come before its tracks, and its cover in them. */
	function withCoverFirst(): Buffer {
		const file = withCover("0:v", 1);
		const [tracks, tags] = [file.indexOf("trak", file.lastIndexOf("moov")) - 4, file.lastIndexOf("udta") - 4];
		const end = tags + file.readUInt32BE(tags);
		const parts = [file.subarray(0, tracks), file.subarray(tags, end), file.subarray(tracks, tags), file.subarray(end)];
		return Buffer.concat(parts);
	}

	/** Three slides of 5 seconds. */
	const slides = () =>
		run([
			...["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=1/5:duration=15", "-c:v", "libx264"],
			...["-f", "mp4", "-movflags", "frag_keyframe+empty_moov", "pipe:1"],
		]);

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
		{ source: "a video that starts after the audio ends", seconds: 18, read: withLateVideo, env: {} },
		{ source: "a second audio nobody will hear", seconds: 10, read: withLongerSecondAudio, env: {} },
		{ source: "a second audio that can't be decoded", seconds: 10, read: withUnknownSecondAudio, env: {} },
		{ source: "a cover image before the video", seconds: 10, read: () => withForgedLength(withCoverFirst()), env: {} },
		{ source: "three slides", seconds: 15, read: slides, env: {} },
		{ source: "three streamed slides", seconds: 15, read: slides, env: STREAMED },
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

	it.each([
		{ rotation: 0, size: { width: 320, height: 180 } },
		{ rotation: 90, size: { width: 180, height: 320 } },
	])("the size of a source turned $rotation° is the one it's shown with", async ({ rotation, size }) => {
		const turned = `${workdir}/turned-${rotation}.mp4`;
		run(["-display_rotation", `${rotation}`, "-i", `${workdir}/clip.mp4`, "-c", "copy", turned]);
		const { events } = await runJob({ source: readFileSync(turned), hasRealTools: true });
		expect(events.find(({ event }) => event === "transcode.started")).toMatchObject(size);
	}, 60_000);

	it("a song isn't a video, although it has a cover image", async () => {
		const { terminal } = await runJob({ source: withCover("0:a", 1), hasRealTools: true });
		expect(terminal).toMatchObject([{ event: "transcode.failed", retriable: false }]);
	}, 60_000);
});
