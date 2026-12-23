/// <reference types="node" />
// A streamed source that the worker stops serving, with real ffmpeg: it warns of what happened and, more often than not,
// exits with 0. Opt-in (`FFMPEG_SMOKE=1`) like ffmpeg.smoke.test.ts.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type JobOptions, runJob, type WorkerRequest } from "./job-test-harness";

const isEnabled = process.env.FFMPEG_SMOKE === "1";
const WHOLE = { event: "transcode.complete", duration: 20 };
const LOST = { event: "transcode.failed", reason: "internal", retriable: true };

/** Since 7.1, ffmpeg can take the length of a refused answer for that of the file, and then it doesn't ask again. */
function takesErrorsForTheEnd(): boolean {
	const version = /version n?(\d+)\.(\d+)/.exec(execFileSync("ffmpeg", ["-version"], { encoding: "utf8" }));
	const [major = 0, minor = 0] = version?.slice(1).map(Number) ?? [];
	return major > 7 || (major === 7 && minor >= 1);
}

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
		// As browsers record it, in fragments and without an index.
		const fragmented = ["-g", "125", "-movflags", "+frag_keyframe+empty_moov+default_base_moof"];
		execFileSync("ffmpeg", [...clip, ...fragmented, `${workdir}/fragmented.mp4`]);
	});

	afterAll(() => {
		if (workdir) rmSync(workdir, { recursive: true, force: true });
	});

	it.each(["clip.mp4", "clip.mkv", "clip.ts"])("is worth another try when it never comes back (%s)", async (name) => {
		const file = source(name);
		const { statusOf, isEncoding } = afterStarted();
		const sourceDiesAt = () => (isEncoding() ? Math.floor(file.length / 2) : undefined);
		const { terminal, uploaded } = await run({ source: file, statusOf, sourceDiesAt });
		expect(terminal).toMatchObject([LOST]);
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
		expect(terminal).toMatchObject([WHOLE]);
	}, 60_000);

	it.each([
		"clip.mp4",
		"fragmented.mp4",
	])("is whole or worth another try, whichever request is refused (%s)", async (name) => {
		const file = source(name);
		const refusing = async (refused?: number) => {
			let requests = 0;
			const statusOf = ({ path, method }: WorkerRequest) => {
				if (method !== "GET" || !path.startsWith("/v1/media/")) return 200;
				requests++;
				return requests === refused ? 403 : 200;
			};
			const { terminal, uploaded } = await run({ source: file, statusOf });
			const seconds = [...(uploaded.get("hls/360p.m3u8") ?? "").matchAll(/#EXTINF:([\d.]+)/g)];
			const encoded = seconds.reduce((total, [, length]) => total + Number(length), 0);
			return {
				requests,
				outcome: { event: terminal[0]?.event, retriable: terminal[0]?.retriable, isWhole: encoded > 19 },
			};
		};
		const { requests, outcome: whole } = await refusing();
		expect(whole).toEqual({ event: "transcode.complete", retriable: undefined, isWhole: true });
		const lost = { event: "transcode.failed", retriable: true, isWhole: false };
		const outcomes: unknown[] = [];
		for (let refused = 1; refused <= requests; refused += 4) {
			const four = Array.from({ length: Math.min(4, requests - refused + 1) }, (_, index) => refusing(refused + index));
			outcomes.push(...(await Promise.all(four)).map(({ outcome }) => outcome));
		}
		for (const outcome of outcomes) expect([whole, lost]).toContainEqual(outcome);
	}, 240_000);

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
		const outcomes = [{ ...WHOLE, hasAudio: true }, ...(takesErrorsForTheEnd() ? [LOST] : [])];
		const expected = outcomes.map((outcome) => [expect.objectContaining(outcome)]);
		for (const { terminal } of jobs) expect(expected).toContainEqual(terminal);
	}, 120_000);
});
