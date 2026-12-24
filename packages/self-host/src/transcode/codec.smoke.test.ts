/// <reference types="node" />
// What a job says of a video that ffmpeg can't decode, with real ffmpeg. Opt-in (`FFMPEG_SMOKE=1`) like
// ffmpeg.smoke.test.ts.

import type { TranscodeSpec } from "@devultur/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { MaxResolution } from "../types";
import { runJob } from "./job-test-harness";
import { planTranscode } from "./plan";

const isEnabled = process.env.FFMPEG_SMOKE === "1";

/** A video in a codec that ffmpeg doesn't know: it can tell how long it lasts, but not see a single frame. */
function undecodableClip(): Buffer {
	const workdir = mkdtempSync(`${tmpdir()}/transcode-codec-`);
	const file = `${workdir}/clip.mp4`;
	const picture = ["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=10:duration=3"];
	execFileSync("ffmpeg", ["-v", "error", ...picture, "-c:v", "libx264", "-preset", "ultrafast", file]);
	const clip = readFileSync(file);
	rmSync(workdir, { recursive: true, force: true });
	clip.write("xxxx", clip.indexOf("avc1", clip.indexOf("stsd")));
	return clip;
}

describe.skipIf(!isEnabled)("a video that can't be decoded (real encode)", { timeout: 60_000 }, () => {
	const presets: [string, TranscodeSpec][] = [
		["a ladder", { hls: { rungs: ["360p"] }, perTitle: false }],
		["a cropped preset", { variants: [{ name: "vertical", crop: "9:16-center", mp4: { rungs: ["360p"] } }] }],
	];

	it.each(presets)("fails for good with %s", async (_name, spec) => {
		const plan = planTranscode(spec, MaxResolution.P720, { reportsOutputs: true });
		const { terminal } = await runJob({ source: undecodableClip(), plan, hasRealTools: true });
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "unsupported_codec", retriable: false }]);
	});
});
