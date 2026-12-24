/// <reference types="node" />
// The percentages that a job reports while it encodes, with real ffmpeg. Opt-in (`FFMPEG_SMOKE=1`) like
// ffmpeg.smoke.test.ts.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { MaxResolution } from "../types";
import { runJob } from "./job-test-harness";
import { planTranscode } from "./plan";

const isEnabled = process.env.FFMPEG_SMOKE === "1";

function clip(): Buffer {
	const workdir = mkdtempSync(`${tmpdir()}/transcode-progress-`);
	const picture = ["-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=30"];
	const encode = ["-c:v", "libx264", "-preset", "ultrafast", `${workdir}/clip.mp4`];
	execFileSync("ffmpeg", ["-v", "error", ...picture, ...encode]);
	const source = readFileSync(`${workdir}/clip.mp4`);
	rmSync(workdir, { recursive: true, force: true });
	return source;
}

// ffmpeg's own progress says nothing until the storyboard has a sheet, which here is at the end.
it.skipIf(!isEnabled)("a job with a storyboard says how far it is during the encode", { timeout: 90_000 }, async () => {
	const plan = planTranscode({ hls: { rungs: ["720p"] }, perTitle: false }, MaxResolution.P720, {
		reportsOutputs: true,
	});
	expect(plan.storyboard).toBe(true);
	const tools = "sleep() { command sleep 0.2; }";
	const { events, terminal } = await runJob({ source: clip(), plan, hasRealTools: true, tools });
	expect(terminal).toMatchObject([{ event: "transcode.complete" }]);
	const reported = events
		.filter(({ phase }) => phase === "encoding")
		.map((event) => (event as { currentSegment?: number }).currentSegment ?? 0);
	expect(reported.filter((percentage) => percentage > 5 && percentage < 95).length).toBeGreaterThan(2);
	expect(reported).toEqual([...reported].sort((a, b) => a - b));
});
