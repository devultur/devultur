/// <reference types="node" />
// A streamed source that the worker stops serving, with real ffmpeg: it warns of what happened and, more often than not,
// exits with 0. Opt-in (`FFMPEG_SMOKE=1`) like ffmpeg.smoke.test.ts.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type JobOptions, runJob, type WorkerRequest } from "./job-test-harness";

const isEnabled = process.env.FFMPEG_SMOKE === "1";

describe.skipIf(!isEnabled)("a streamed source the worker stops serving (real encode)", () => {
	let workdir = "";

	const source = (name: string) => readFileSync(`${workdir}/${name}`);
	const run = (options: JobOptions) =>
		runJob({
			hasRealTools: true,
			tools: "sleep() { command sleep 0.2; }",
			env: { STREAM_ABOVE_BYTES: "1" },
			...options,
		});

	/** Tells the requests of the encode, and what comes after it, from the ones that look at the source before. */
	function afterStarted() {
		let hasStarted = false;
		const statusOf = ({ event }: WorkerRequest) => {
			hasStarted ||= event?.event === "transcode.started";
			return 200;
		};
		return { statusOf, isEncoding: () => hasStarted };
	}

	beforeAll(() => {
		workdir = mkdtempSync(`${tmpdir()}/devultur-streaming-smoke-`);
		const clip = [
			...["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=25:duration=20"],
			...["-f", "lavfi", "-i", "sine=duration=20", "-c:a", "aac"],
			...["-c:v", "libx264", "-preset", "ultrafast", "-b:v", "3M"],
		];
		execFileSync("ffmpeg", [...clip, "-movflags", "+faststart", `${workdir}/clip.mp4`]);
		for (const copy of ["clip.mkv", "clip.ts"]) {
			execFileSync("ffmpeg", ["-v", "error", "-i", `${workdir}/clip.mp4`, "-c", "copy", `${workdir}/${copy}`]);
		}
	});

	afterAll(() => {
		if (workdir) rmSync(workdir, { recursive: true, force: true });
	});

	it.each(["clip.mp4", "clip.mkv", "clip.ts"])("is worth another try when it never comes back (%s)", async (name) => {
		const file = source(name);
		const { statusOf, isEncoding } = afterStarted();
		const sourceDiesAt = () => (isEncoding() ? Math.floor(file.length / 2) : undefined);
		const { terminal, uploaded } = await run({ source: file, statusOf, sourceDiesAt });
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "internal", retriable: true }]);
		expect(uploaded.has("hls/playlist.m3u8")).toBe(false);
	}, 60_000);

	it("rides out a cut in the middle of the encode", async () => {
		const file = source("clip.mp4");
		const { statusOf, isEncoding } = afterStarted();
		let hasDied = false;
		const sourceDiesAt = () => {
			if (hasDied || !isEncoding()) return undefined;
			hasDied = true;
			return Math.floor(file.length / 2);
		};
		const { terminal } = await run({ source: file, statusOf, sourceDiesAt });
		expect(hasDied).toBe(true);
		expect(terminal).toMatchObject([{ event: "transcode.complete", duration: 20 }]);
	}, 60_000);

	it("rides out an error of the worker, whichever request gets it", async () => {
		const file = source("clip.mp4");
		const refusing = (refused: number) => {
			let requests = 0;
			const statusOf = ({ path, method }: WorkerRequest) => {
				if (method !== "GET" || !path.startsWith("/v1/media/")) return 200;
				requests++;
				return requests === refused ? 503 : 200;
			};
			return run({ source: file, statusOf });
		};
		const jobs = await Promise.all(Array.from({ length: 8 }, (_, index) => refusing(index + 1)));
		const whole = expect.objectContaining({ event: "transcode.complete", duration: 20, hasAudio: true });
		expect(jobs.map(({ terminal }) => terminal)).toEqual(jobs.map(() => [whole]));
	}, 120_000);
});
