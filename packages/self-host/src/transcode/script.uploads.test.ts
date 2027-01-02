// What a job does when something fails. The worker deletes the original of a job that reports itself complete, so a job
// with an output missing must never do it.
import type { TranscodeSpec } from "@devultur/core";
import { describe, expect, it, vi } from "vitest";
import { MaxResolution } from "../types";
import { DROPPED, OUTPUTS, runJob, SOURCE, type WorkerRequest } from "./job-test-harness";
import { planTranscode } from "./plan";

const isOutput = (path: string, output: string) => path.startsWith(`${OUTPUTS}${output}`);
const COMPLETE = [expect.objectContaining({ event: "transcode.complete" })];
const failedWith = (reason: string, retriable: boolean) => [
	expect.objectContaining({ event: "transcode.failed", reason, retriable }),
];

vi.setConfig({ testTimeout: 60_000 });

describe.concurrent("the start of a job says how big the source is", () => {
	const startedWith = async (size: string) => {
		const tools = `ffprobe() { case "$*" in *rotation*) ${size} ;; *width,height*) echo 1280,720 ;; *stream=index*) echo 1 ;; *) echo 10 ;; esac; }`;
		const { events } = await runJob({ tools });
		const { width, height, duration } = events.find(({ event }) => event === "transcode.started") ?? {};
		return { width, height, duration };
	};

	it.each([
		["", 1920, 1080],
		["rotation=0", 1920, 1080],
		["rotation=180", 1920, 1080],
		["rotation=-90", 1080, 1920],
		["rotation=270", 1080, 1920],
	])("as it's shown: 1920×1080 %s", async (rotation, width, height) => {
		const size = `printf 'width=1920\\nheight=1080\\n${rotation}\\n'`;
		expect(await startedWith(size)).toEqual({ width, height, duration: 10 });
	});

	it.each([
		["ffprobe fails", "return 1"],
		["there is no size", "echo N/A"],
		["it isn't a size", "printf 'width=0\\nheight=1080\\n'"],
	])("or leaves it out when %s", async (_name, size) => {
		expect(await startedWith(size)).toEqual({ width: undefined, height: undefined, duration: 10 });
	});
});

describe.concurrent("a job reports itself complete", () => {
	it("when the worker took every output", async () => {
		const { exitCode, uploaded, terminal } = await runJob();
		expect(exitCode).toBe(0);
		expect(terminal).toEqual(COMPLETE);
		expect([...uploaded.keys()].sort()).toEqual([
			"hls/360p.m3u8",
			"hls/360p_000.ts",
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
		false,
		true,
	])("one rendition after another, each playlist after its segments (encrypted: %s)", async (encrypt) => {
		// ffmpeg is done by the first look: its segments go up with the rest.
		const { uploaded, terminal } = await runJob({ tools: "kill() { return 1; }", encrypt });
		expect(terminal).toEqual(COMPLETE);
		// The master last: until then the video is the one that was there before.
		expect([...uploaded.keys()]).toEqual([
			"hls/360p_000.ts",
			"hls/360p.m3u8",
			"hls/720p_000.ts",
			"hls/720p.m3u8",
			"thumbnails/poster.jpg",
			"thumbnails/thumbnail.jpg",
			"storyboard/sprite-0.jpg",
			"storyboard/storyboard.vtt",
			"mp4/main-720p.mp4",
			"hls/playlist.m3u8",
		]);
	});

	it("never with a playlist when it refused one of its segments", async () => {
		const statusOf = ({ path }: WorkerRequest) => (isOutput(path, "hls/720p_000.ts") ? 403 : 200);
		const { terminal, uploaded } = await runJob({ tools: "kill() { return 1; }", statusOf });
		expect(terminal).toEqual(failedWith("internal", true));
		expect([...uploaded.keys()]).toEqual(["hls/360p_000.ts", "hls/360p.m3u8"]);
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

	it("when nobody says how big its source is", async () => {
		const { terminal } = await runJob({ isIgnored: ({ method, path }) => method === "HEAD" && path === SOURCE });
		expect(terminal).toEqual(COMPLETE);
	});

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

	it("with its own name in every HLS file but the master", async () => {
		const { uploaded, terminal } = await runJob({ env: { RUN_NAME: "a1b2c3d4e5f6" } });
		expect(terminal).toEqual(COMPLETE);
		const hls = [...uploaded.keys()].filter((path) => path.startsWith("hls/")).sort();
		expect(hls).toEqual([
			"hls/360p_a1b2c3d4e5f6.m3u8",
			"hls/360p_a1b2c3d4e5f6_000.ts",
			"hls/720p_a1b2c3d4e5f6.m3u8",
			"hls/720p_a1b2c3d4e5f6_000.ts",
			"hls/playlist.m3u8",
		]);
		const rungs = uploaded.get("hls/playlist.m3u8")?.match(/^.+\.m3u8$/gm);
		expect(rungs).toEqual(["360p_a1b2c3d4e5f6.m3u8", "720p_a1b2c3d4e5f6.m3u8"]);
		expect(uploaded.get("hls/360p_a1b2c3d4e5f6.m3u8")).toContain("360p_a1b2c3d4e5f6_000.ts");
	});

	it.each([
		"hls/360p_a1b2c3d4e5f6_000.ts",
		"hls/720p_a1b2c3d4e5f6.m3u8",
		"mp4/main-720p.mp4?multipart=create",
		"mp4/main-720p.mp4?uploadId=u1&partNumber=2",
		"storyboard/storyboard.vtt",
		"mp4/main-720p.mp4?multipart=complete",
	])("and when it refused %s, the video that was there before is the one that plays", async (refused) => {
		const { uploaded, terminal } = await runJob({
			env: { RUN_NAME: "a1b2c3d4e5f6" },
			multipartThresholdBytes: 5,
			statusOf: ({ path }) => (isOutput(path, refused) ? 403 : 200),
		});
		expect(terminal).toEqual(failedWith("internal", true));
		const replaced = [...uploaded.keys()].filter(
			(path) => /^(hls|mp4)\//.test(path) && !/_a1b2c3d4e5f6|multipart=create|partNumber=/.test(path),
		);
		expect(replaced).toEqual([]);
	});

	it.each(["", "../x", "A1B2C3D4E5F6", "a b", "$(id)"])("with the names of before when its own is %j", async (name) => {
		const { uploaded, terminal } = await runJob({ env: { RUN_NAME: name } });
		expect(terminal).toEqual(COMPLETE);
		expect(uploaded.has("hls/720p_000.ts")).toBe(true);
	});

	it("without what the job before it left on the same disk", async () => {
		const leftovers = ["output/720p_zzzzzzzzzzzz_000.ts", "mp4/main-4k.mp4", "uploads/main-720p.mp4"];
		const tools = `mkdir -p /tmp/output /tmp/mp4 /tmp/uploads\n${leftovers.map((file) => `echo old > /tmp/${file}`).join("\n")}`;
		const { uploaded, terminal } = await runJob({ tools });
		expect(terminal).toEqual(COMPLETE);
		expect(uploaded.get("mp4/main-720p.mp4")).toBe("media\n");
		expect([...uploaded.keys()].filter((path) => /zzz|4k/.test(path))).toEqual([]);
	});

	// The encode is over by the first look at its segments, and there's a second one at most.
	const ONE_PASS = `sleep() { until [ -e /tmp/ffmpeg_progress ]; do command sleep 0.05; done; }
kill() { PASSES=$((PASSES + 1)); [ "$PASSES" -eq 1 ]; }`;

	it.each([
		{ when: "while it encoded", tools: ONE_PASS, writes: 0, sent: [] },
		{ when: "while a segment went up", tools: ONE_PASS, writes: 1, sent: ["hls/360p_000.ts"] },
		{ when: "at the very end", tools: "kill() { return 1; }", writes: 0, sent: [] },
	])("never after ffmpeg filled the disk $when, although it exits with 0", async ({ tools, writes, sent }) => {
		const fullDisk = `dd() { case "$*" in *disk-check*) WRITES=$((WRITES + 1)); [ "$WRITES" -le ${writes} ] ;; *) command dd "$@" ;; esac; }`;
		const { exitCode, terminal, uploaded } = await runJob({ tools: `${tools}\n${fullDisk}` });
		expect(exitCode).toBe(1);
		expect(terminal).toEqual(failedWith("internal", true));
		expect(terminal[0]?.error).toContain("full disk");
		expect([...uploaded.keys()]).toEqual(sent);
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

describe.concurrent("an app that takes its time to answer", () => {
	it("gets the end of the job once, and no failure after it", async () => {
		const { exitCode, terminal } = await runJob({ isIgnored: ({ event }) => event?.event === "transcode.complete" });
		expect(terminal).toEqual(COMPLETE);
		expect(exitCode).toBe(0);
	});

	it("gets the end of the job later, when the worker couldn't even be reached", async () => {
		// curl exits the same when it couldn't connect in time and when nobody answered: here, the first time nothing was sent.
		const tools = `curl() {
  case "$*" in *transcode.complete*) if [ ! -e /tmp/unreachable ]; then touch /tmp/unreachable; printf 0; return 28; fi ;; esac
  command curl "$@"
}`;
		const { exitCode, terminal } = await runJob({ tools });
		expect(terminal).toEqual(COMPLETE);
		expect(exitCode).toBe(0);
	});

	it("gets the failure once", async () => {
		const isIgnored = ({ event }: WorkerRequest) => event?.event === "transcode.failed";
		const { exitCode, terminal } = await runJob({ source: "broken", isIgnored });
		expect(terminal).toEqual(failedWith("invalid_input", false));
		expect(exitCode).toBe(1);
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
		["was told to stop by the host", 255, "stopped by the host"],
		["ran out of disk", 228, "full disk"],
	])("is worth another try when ffmpeg %s", async (_name, code, stage) => {
		const { terminal } = await runJob(failing(code));
		expect(terminal).toEqual(failedWith("internal", true));
		expect(terminal[0]?.error).toContain(stage);
	});

	describe("before the encode, while it measured a cropped frame", () => {
		const spec = {
			perTitle: false,
			variants: [{ name: "vertical", crop: "9:16-center", mp4: { rungs: ["720p"] } }],
		} satisfies TranscodeSpec;
		const plan = planTranscode(spec, MaxResolution.P720, { reportsOutputs: true });

		it("blames the file that can't be decoded", async () => {
			const { exitCode, terminal } = await runJob({ ...failing(183), plan });
			expect(terminal).toEqual(failedWith("unsupported_codec", false));
			expect(exitCode).toBe(1);
		});

		it("blames the file that has no frames, which ffmpeg takes for a success", async () => {
			const ffprobe =
				'ffprobe() { case "$*" in *crop-*) return 1 ;; *width,height*) echo 1280,720 ;; *) echo 10 ;; esac; }';
			const { terminal } = await runJob({ tools: `${failing(0).tools}\n${ffprobe}`, plan });
			expect(terminal).toEqual(failedWith("unsupported_codec", false));
		});

		it("is worth another try when the machine is to blame", async () => {
			const { terminal } = await runJob({ ...failing(137), plan });
			expect(terminal).toEqual(failedWith("internal", true));
			expect(terminal[0]?.error).toContain("out of memory");
		});

		it("is worth another try when the disk is full, which ffmpeg 5.1 doesn't say", async () => {
			const fullDisk = 'dd() { case "$*" in *disk-check*) return 1 ;; *) command dd "$@" ;; esac; }';
			const { terminal } = await runJob({ tools: `${failing(1).tools}\n${fullDisk}`, plan });
			expect(terminal).toEqual(failedWith("internal", true));
			expect(terminal[0]?.error).toContain("full disk");
		});

		it("is worth another try when the worker stopped serving the source", async () => {
			const env = { STREAM_ABOVE_BYTES: "1", FAKE_LOG: "[http @ 0x1] HTTP error 503 Service Unavailable" };
			const tools = 'ffmpeg() { report "$FAKE_LOG"; return 8; }';
			expect((await runJob({ env, tools, plan })).terminal).toEqual(failedWith("internal", true));
		});
	});

	describe("while it streamed its source", () => {
		const env = { STREAM_ABOVE_BYTES: "1" };
		const failingEncode = { env, tools: 'ffmpeg() { report "$FAKE_LOG"; return 8; }' };

		it.each([
			[
				"couldn't open the source",
				"HTTP error 503 Service Unavailable\n[in#0] Error opening input: Server returned 5XX",
			],
			["lost a part of it and blames the file", "HTTP error 403 Forbidden\n[avi] Could not find codec parameters"],
		])("is worth another try when ffmpeg %s", async (_name, log) => {
			const { terminal } = await runJob({ ...failingEncode, env: { ...env, FAKE_LOG: `[http @ 0x1] ${log}` } });
			expect(terminal).toEqual(failedWith("internal", true));
		});

		it("and when the worker doesn't serve it anymore", async () => {
			let hasStarted = false;
			const statusOf = ({ event, path }: WorkerRequest) => {
				hasStarted ||= event?.event === "transcode.started";
				return hasStarted && path === SOURCE ? 503 : 200;
			};
			expect((await runJob({ ...failingEncode, statusOf })).terminal).toEqual(failedWith("internal", true));
		});

		it("isn't when the source is what can't be decoded", async () => {
			expect((await runJob(failingEncode)).terminal).toEqual(failedWith("unsupported_codec", false));
		});
	});

	it("exits like a crash when its report didn't get through, so that the runner sends one", async () => {
		const statusOf = ({ event }: WorkerRequest) => (event?.event === "transcode.failed" ? 503 : 200);
		expect((await runJob({ ...failing(1), statusOf })).exitCode).toBe(255);
	});
});

describe.concurrent("the source of a job", () => {
	const source = Array.from({ length: 1_000 }, (_, line) => `line ${line}\n`).join("");

	it("is downloaded whole although no connection gets to its end", async () => {
		const sourceDiesAt = ({ start = 0 }: WorkerRequest) => (start + 3_000 < source.length ? start + 3_000 : undefined);
		const tools = 'echo "the source of another job" > /tmp/input';
		const { terminal, input } = await runJob({ source, sourceDiesAt, tools });
		expect(terminal).toEqual(COMPLETE);
		expect(input).toBe(source);
	});

	it("isn't downloaded when it's too big, although nobody answered the first time its size was asked", async () => {
		const statusOf = ({ method, attempt }: WorkerRequest) => (method === "HEAD" && attempt === 1 ? DROPPED : 200);
		const { terminal, input } = await runJob({ source, statusOf, env: { STREAM_ABOVE_BYTES: "5000" } });
		expect(terminal).toEqual(COMPLETE);
		expect(input).toBeUndefined();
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

	it.each([
		"width,height",
		"stream=index",
	])("is worth another try when nobody could read its %s, instead of going on without it", async (entries) => {
		// Only the source can't be read: the outputs are on the disk.
		const tools = `ffprobe() { case "$*" in *${entries}*http://*) return 1 ;; *format=duration*) echo 10 ;; *) echo 1280,720 ;; esac; }`;
		const { terminal } = await runJob({ tools, env: { STREAM_ABOVE_BYTES: "1" } });
		expect(terminal).toEqual(failedWith("internal", true));
	});

	it("isn't when the file is no video", async () => {
		expect((await runJob({ source: "broken" })).terminal).toEqual(failedWith("invalid_input", false));
	});
});
