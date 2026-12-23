// What a job does when something fails. The worker deletes the original of a job that reports itself complete, so a job
// with an output missing must never do it.
import { describe, expect, it, vi } from "vitest";
import { DROPPED, OUTPUTS, runJob, SOURCE, type WorkerRequest } from "./job-test-harness";

const isOutput = (path: string, output: string) => path.startsWith(`${OUTPUTS}${output}`);
const COMPLETE = [expect.objectContaining({ event: "transcode.complete" })];
const failedWith = (reason: string, retriable: boolean) => [
	expect.objectContaining({ event: "transcode.failed", reason, retriable }),
];

vi.setConfig({ testTimeout: 60_000 });

describe.concurrent("a job reports itself complete", () => {
	it("when the worker took every output", async () => {
		const { exitCode, uploaded, terminal } = await runJob();
		expect(exitCode).toBe(0);
		expect(terminal).toEqual(COMPLETE);
		expect([...uploaded.keys()].sort()).toEqual([
			"hls/720p.m3u8",
			"hls/720p_000.ts",
			"hls/playlist.m3u8",
			"mp4/main-720p.mp4",
			"storyboard/sprite-0.jpg",
			"storyboard/storyboard.vtt",
			"thumbnails/poster.jpg",
			"thumbnails/thumbnail.jpg",
		]);
	});

	it.each([
		"hls/playlist.m3u8",
		"mp4/",
		"storyboard/",
		"thumbnails/poster.jpg",
		"thumbnails/thumbnail.jpg",
	])("never when it refused %s", async (output) => {
		const { exitCode, terminal } = await runJob({ statusOf: ({ path }) => (isOutput(path, output) ? 403 : 200) });
		expect(exitCode).toBe(1);
		expect(terminal).toEqual(failedWith("internal", true));
		expect(terminal[0]?.error).toContain("at uploading");
	});

	it.each([
		["refused it once", 503],
		["cut the connection", DROPPED],
	])(
		"after sending an output again, when the worker %s",
		async (_name, status) => {
			const { uploaded, terminal } = await runJob({
				statusOf: ({ path, attempt }) => (isOutput(path, "thumbnails/") && attempt === 1 ? status : 200),
			});
			expect(terminal).toEqual(COMPLETE);
			expect(uploaded.get("thumbnails/poster.jpg")).toBe("media\n");
		},
		20_000,
	);

	it("after sending a part of a large MP4 again, whole", async () => {
		const { uploaded, terminal } = await runJob({
			multipartThresholdBytes: 5,
			statusOf: ({ path, attempt }) => (path.includes("partNumber=1") && attempt === 1 ? DROPPED : 200),
		});
		expect(terminal).toEqual(COMPLETE);
		const mp4 = [...uploaded]
			.filter(([path]) => path.startsWith("mp4/"))
			.map(([path, body]) => [path.split("?")[1], body]);
		expect(mp4).toEqual([
			["multipart=create", '{"size":6,"contentType":"video/mp4"}'],
			["uploadId=u1&partNumber=1", "medi"],
			["uploadId=u1&partNumber=2", "a\n"],
			[
				"multipart=complete",
				'{"uploadId":"u1","parts":[{"partNumber":1,"etag":"\\"e1\\""},{"partNumber":2,"etag":"\\"e2\\""}]}',
			],
		]);
	});

	it.each([
		["while it encoded", ""],
		["at the very end", "kill() { return 1; }"],
	])("never after ffmpeg filled the disk %s, although it exits with 0", async (_name, loopTools) => {
		const tools = `${loopTools}\ndd() { case "$*" in *disk-check*) return 1 ;; esac; command dd "$@"; }`;
		const { exitCode, terminal, uploaded } = await runJob({ tools });
		expect(exitCode).toBe(1);
		expect(terminal).toEqual(failedWith("internal", true));
		expect(terminal[0]?.error).toContain("full disk");
		expect(uploaded.size).toBe(0);
	});
});

describe.concurrent("the events of a job", () => {
	it("only inform: a job goes on without the progress ones", async () => {
		const { terminal } = await runJob({
			statusOf: ({ event }) => (/progress|started/.test(event?.event ?? "") ? DROPPED : 200),
		});
		expect(terminal).toEqual(COMPLETE);
	});

	it("take the video out of the queue and say its length, even after a blip", async () => {
		const failedOnce = new Set<string>();
		const { events } = await runJob({
			statusOf: ({ event }) => {
				const name = event?.phase === "downloading" ? "downloading" : event?.event;
				if (!name || !/downloading|started|complete/.test(name) || failedOnce.has(name)) return 200;
				failedOnce.add(name);
				return DROPPED;
			},
		});
		const names = events.map(({ event, phase }) => phase ?? event);
		expect(names.slice(0, 2)).toEqual(["downloading", "transcode.started"]);
		expect(names.at(-1)).toBe("transcode.complete");
	});
});

describe.concurrent("a job that fails", () => {
	const failing = (exitCode: number) => ({ tools: `ffmpeg() { return ${exitCode}; }` });

	it("exits with 1 once reported, although ffmpeg's own codes look like signals", async () => {
		const { exitCode, terminal } = await runJob(failing(183));
		expect(terminal).toEqual(failedWith("unsupported_codec", false));
		expect(exitCode).toBe(1);
	});

	it.each([
		["got killed for its memory", 137, "out of memory"],
		["was stopped by the host", 143, "stopped by the host"],
		["ran out of disk", 228, "full disk"],
	])("is worth another try when ffmpeg %s", async (_name, code, stage) => {
		const { terminal } = await runJob(failing(code));
		expect(terminal).toEqual(failedWith("internal", true));
		expect(terminal[0]?.error).toContain(stage);
	});

	describe("while it streamed its source", () => {
		const env = { STREAM_ABOVE_BYTES: "1" };
		// The encode reads the source; the second time, `ffmpeg` only decodes a second of it.
		const failingEncode = (decodeExit: number) => ({
			env,
			tools: `ffmpeg() { case "$*" in *"-t 1"*) return ${decodeExit} ;; esac; return 8; }`,
		});

		it("is worth another try when the source is fine now", async () => {
			expect((await runJob(failingEncode(0))).terminal).toEqual(failedWith("internal", true));
		});

		it("and when the worker doesn't serve it anymore", async () => {
			let hasStarted = false;
			const statusOf = ({ event, path }: WorkerRequest) => {
				hasStarted ||= event?.event === "transcode.started";
				return hasStarted && path === SOURCE ? 503 : 200;
			};
			expect((await runJob({ ...failingEncode(1), statusOf })).terminal).toEqual(failedWith("internal", true));
		});

		it("isn't when the source is what can't be decoded", async () => {
			expect((await runJob(failingEncode(1))).terminal).toEqual(failedWith("unsupported_codec", false));
		});
	});

	it("exits like a crash when its report didn't get through, so that the runner sends one", async () => {
		const statusOf = ({ event }: WorkerRequest) => (event?.event === "transcode.failed" ? 503 : 200);
		expect((await runJob({ ...failing(1), statusOf })).exitCode).toBe(255);
	});
});

describe.concurrent("a job without a source it can encode", () => {
	it.each([
		["downloaded", {}],
		["streamed", { STREAM_ABOVE_BYTES: "1" }],
	])(
		"is worth another try when the worker didn't serve it (%s)",
		async (_name, env: Record<string, string>) => {
			const statusOf = ({ path, method }: WorkerRequest) => (path === SOURCE && method === "GET" ? 503 : 200);
			expect((await runJob({ statusOf, env })).terminal).toEqual(failedWith("internal", true));
		},
		20_000,
	);

	it("isn't when the file is no video", async () => {
		expect((await runJob({ source: "broken" })).terminal).toEqual(failedWith("invalid_input", false));
	});
});
