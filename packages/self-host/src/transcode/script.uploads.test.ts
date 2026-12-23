/// <reference types="node" />
// The whole runner script, run for real with `sh` and `curl` against a fake worker, with an ffmpeg that writes fixed
// files. What matters is what happens when something fails: the worker deletes the original of a job that reports itself
// complete, so a job with an output missing must never do it.
import type { TranscodeSpec } from "@devultur/core";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { MaxResolution } from "../types";
import { planTranscode } from "./plan";
import { buildScript } from "./script";

const SOURCE = "/v1/media/private/video/v1/raw/clip.mp4";
const OUTPUTS = "/v1/upload/private/video/v1/";
/** An HLS ladder, a standalone MP4, a storyboard, a poster and a thumbnail: every kind of output. */
const SPEC = { hls: { rungs: ["720p"] }, mp4: { rungs: ["720p"] }, perTitle: false } satisfies TranscodeSpec;
const PLAN = planTranscode(SPEC, MaxResolution.P720, { reportsOutputs: true });

// `ffmpeg` leaves one file of each kind; `ffprobe` reads any source but a "broken" one as a ten-second 720p clip.
const FAKE_TOOLS = [
	"sleep() { :; }",
	"ffmpeg() { for OUT in output/720p_000.ts mp4/main-720p.mp4 storyboard/sprite-0.jpg poster.jpg thumbnail.jpg; do echo media > /tmp/$OUT; done; printf '#EXTINF:2.0,\\n720p_000.ts\\n' > /tmp/output/720p.m3u8; }",
	'ffprobe() { if grep -qs broken /tmp/input; then return 1; fi; case "$*" in *format=duration*) echo 10 ;; *width,height*) echo 1280,720 ;; esac; }',
].join("\n");

interface RunnerEvent {
	event: string;
	phase?: string;
	error?: string;
	reason?: string;
	retriable?: boolean;
}

interface Request {
	method: string;
	path: string;
	/** 1 the first time this method and path are asked for. */
	attempt: number;
	event?: RunnerEvent;
}

interface JobOptions {
	/** What the worker answers to each request: 200 when absent. `DROPPED` cuts the connection. */
	statusOf?: (request: Request) => number;
	source?: string;
	/** Shell that replaces some of the fake tools. */
	tools?: string;
	env?: Record<string, string>;
	multipartThresholdBytes?: number;
}

const DROPPED = 0;

/** What the worker's upload routes answer: a multipart of two parts for the MP4, `{}` for everything else. */
function uploadAnswer(path: string): string {
	if (path.includes("multipart=create")) return '{"uploadId":"u1","partSize":4,"partCount":2}';
	const partNumber = /partNumber=(\d)/.exec(path)?.[1];
	return partNumber ? `{"partNumber":${partNumber},"etag":"\\"e${partNumber}\\""}` : "{}";
}

async function runJob({ statusOf = () => 200, source = "clip", tools = "", env = {}, ...options }: JobOptions = {}) {
	const workdir = mkdtempSync(`${tmpdir()}/transcode-uploads-`);
	const attempts = new Map<string, number>();
	const uploaded = new Map<string, string>();
	const events: RunnerEvent[] = [];
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => (body += chunk));
		request.on("end", () => {
			const { url: path = "", method = "" } = request;
			const event = path === "/callback" ? (JSON.parse(body) as RunnerEvent) : undefined;
			const attempt = (attempts.get(`${method} ${path}`) ?? 0) + 1;
			attempts.set(`${method} ${path}`, attempt);
			const status = statusOf({ method, path, attempt, event });
			if (status === DROPPED) return request.socket.destroy();
			if (status === 200 && path.startsWith(OUTPUTS)) uploaded.set(path.slice(OUTPUTS.length), body);
			if (status === 200 && event) events.push(event);
			const answer = path === SOURCE ? source : uploadAnswer(path);
			response.writeHead(status, { "content-length": answer.length }).end(answer);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const built = buildScript({
		videoId: "v1",
		maxResolution: MaxResolution.P720,
		outputPrefix: "private/video/v1/hls/",
		thumbnailKey: "private/video/v1/thumbnails/thumbnail.jpg",
		plan: PLAN,
		...options,
	});
	// Retries wait the shortest curl allows without backing off, and the tests run at once: most of them only wait.
	const script = `${FAKE_TOOLS}\n${tools}\n${built}`
		.replaceAll("/tmp/", `${workdir}/`)
		.replaceAll(/--retry-delay \d/g, "--retry-delay 1");
	const run = await promisify(execFile)("sh", ["-c", script], {
		env: {
			PATH: process.env.PATH ?? "",
			WORKER_URL: url,
			INPUT_KEY: SOURCE.slice("/v1/media/".length),
			CALLBACK_URL: `${url}/callback`,
			...env,
		},
	}).then(
		() => 0,
		(error: { code: number }) => error.code,
	);
	await new Promise((resolve) => server.close(resolve));
	rmSync(workdir, { recursive: true, force: true });
	const terminal = events.filter(({ event }) => /complete|failed/.test(event));
	return { exitCode: run, uploaded, events, terminal };
}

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
		["got killed for its memory", 137],
		["was stopped by the host", 143],
		["ran out of disk", 228],
	])("is worth another try when ffmpeg %s", async (_name, code) => {
		expect((await runJob(failing(code))).terminal).toEqual(failedWith("internal", true));
	});

	it("exits like a crash when its report didn't get through, so that the runner sends one", async () => {
		const statusOf = ({ event }: Request) => (event?.event === "transcode.failed" ? 503 : 200);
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
			const statusOf = ({ path, method }: Request) => (path === SOURCE && method === "GET" ? 503 : 200);
			expect((await runJob({ statusOf, env })).terminal).toEqual(failedWith("internal", true));
		},
		20_000,
	);

	it("isn't when the file is no video", async () => {
		expect((await runJob({ source: "broken" })).terminal).toEqual(failedWith("invalid_input", false));
	});
});
