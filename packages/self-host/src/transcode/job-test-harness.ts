/// <reference types="node" />
// Runs the whole runner script for real, with `sh` and `curl`, against a fake worker on localhost. ffmpeg and ffprobe are
// fakes that write fixed files, unless the test asks for the real ones.
import type { TranscodeSpec } from "@devultur/core";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { MaxResolution } from "../types";
import { planTranscode } from "./plan";
import { type BuildScriptOptions, buildScript } from "./script";

export const SOURCE = "/v1/media/private/video/v1/raw/clip.mp4";
export const OUTPUTS = "/v1/upload/private/video/v1/";

/** An HLS ladder, a standalone MP4, a storyboard, a poster and a thumbnail: every kind of output. */
const SPEC = { hls: { rungs: ["360p", "720p"] }, mp4: { rungs: ["720p"] }, perTitle: false } satisfies TranscodeSpec;

// `ffmpeg` lists `FAKE_PACKETS` when it's asked for the packets of the source, and logs `FAKE_MEASURE_LOG`. To encode it, it
// leaves one file of each kind, two playlists of `FAKE_ENCODED` seconds and the progress `FAKE_OUT_TIME_US`, and logs
// `FAKE_LOG`.
// `ffprobe` reads any source but a "broken" one as a 720p clip with sound, whose header says `FAKE_HEADER`. That of the MP4
// that comes out says `FAKE_MP4`.
const FAKE_TOOLS = [
	"sleep() { :; }",
	// Their warnings, in the file they are told.
	`report() { REPORT=\${FFREPORT#file=}; [ -z "$REPORT" ] || echo "$1" > "\${REPORT%:level=24}"; }`,
	`ffmpeg() {
  case "$*" in
    *framecrc*) printf '%s' "$FAKE_PACKETS"; report "$FAKE_MEASURE_LOG"; return ;;
    *"-h long"*) return ;;
  esac
  for OUT in mp4/main-720p.mp4 storyboard/sprite-0.jpg poster.jpg thumbnail.jpg; do echo media > /tmp/$OUT; done
  for RUNG in 360p 720p; do
    echo media > /tmp/output/\${RUNG}\${RUN_SUFFIX}_000.ts
    printf '#EXTINF:%s,\\n%s_000.ts\\n' "\${FAKE_ENCODED-10}" "$RUNG$RUN_SUFFIX" > /tmp/output/$RUNG$RUN_SUFFIX.m3u8
  done
  report "$FAKE_LOG"
  printf 'out_time_us=N/A\\nout_time_us=%s\\nprogress=end\\n' "\${FAKE_OUT_TIME_US-N/A}" > /tmp/ffmpeg_progress
}`,
	`ffprobe() {
  if grep -qs broken /tmp/input; then return 1; fi
  case "$*" in
    *format=duration*mp4/*) echo "\${FAKE_MP4-N/A}" ;;
    *format=duration*) echo "\${FAKE_HEADER-10}" ;;
    *rotation*) printf 'width=1280\\nheight=720\\n' ;;
    *width,height*) echo 1280,720 ;;
    *stream=index*) echo 1 ;;
  esac
}`,
].join("\n");

/** What ffmpeg lists of a source with one packet a second, in its stream 0 (the video) or 1 (the audio). */
export function packets(seconds: number, { stream = 0 } = {}): string {
	const lines = Array.from({ length: seconds }, (_, second) => `${stream}, ${second}, ${second}, 1, 100, 0x0\n`);
	return `#tb ${stream}: 1/1\n${lines.join("")}`;
}

export interface RunnerEvent {
	event: string;
	phase?: string;
	duration?: number;
	width?: number;
	height?: number;
	error?: string;
	reason?: string;
	retriable?: boolean;
}

export interface WorkerRequest {
	method: string;
	path: string;
	/** 1 the first time this method and path are asked for. */
	attempt: number;
	/** First byte that it asks for of the source. */
	start?: number;
	event?: RunnerEvent;
}

export interface JobOptions extends Partial<Pick<BuildScriptOptions, "plan" | "multipartThresholdBytes" | "encrypt">> {
	/** What the worker answers to each request: 200 when absent. `DROPPED` cuts the connection. */
	statusOf?: (request: WorkerRequest) => number;
	/** Byte of the source where the connection that serves it dies, for each request. None when absent. */
	sourceDiesAt?: (request: WorkerRequest) => number | undefined;
	/** Requests that the worker takes and never answers. */
	isIgnored?: (request: WorkerRequest) => boolean;
	source?: string | Buffer;
	/** Shell that replaces some of the fake tools. */
	tools?: string;
	/** The ffmpeg and ffprobe of this machine. */
	hasRealTools?: boolean;
	env?: Record<string, string>;
}

export const DROPPED = 0;

/** What the worker's upload routes answer: a multipart of two parts for the MP4, `{}` for everything else. */
function uploadAnswer(path: string): string {
	if (path.includes("multipart=create")) return '{"uploadId":"u1","partSize":4,"partCount":2}';
	const partNumber = /partNumber=(\d)/.exec(path)?.[1];
	return partNumber ? `{"partNumber":${partNumber},"etag":"\\"e${partNumber}\\""}` : "{}";
}

/**
 * Runs one job. `uploaded` has what the worker took, by path after `OUTPUTS`, and `input`, the source it downloaded, if it did.
 */
export async function runJob(options: JobOptions = {}) {
	const {
		statusOf = () => 200,
		sourceDiesAt = () => undefined,
		isIgnored = () => false,
		source = "clip",
		tools = "",
		hasRealTools = false,
		env = {},
		...scriptOptions
	} = options;
	const file = Buffer.from(source);
	const workdir = mkdtempSync(`${tmpdir()}/transcode-job-`);
	const attempts = new Map<string, number>();
	const uploaded = new Map<string, string>();
	const events: RunnerEvent[] = [];
	const server = createServer((request, response) => {
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", () => {
			const { url: path = "", method = "" } = request;
			const body = Buffer.concat(chunks).toString();
			const event = path === "/callback" ? (JSON.parse(body) as RunnerEvent) : undefined;
			const attempt = (attempts.get(`${method} ${path}`) ?? 0) + 1;
			attempts.set(`${method} ${path}`, attempt);
			const status = statusOf({ method, path, attempt, event });
			// A worker behind a rate limit says how long to wait, which can be more than the job is worth.
			if (status >= 400) response.setHeader("retry-after", "3600");
			if (status === DROPPED) return request.socket.destroy();
			if (status === 200 && path.startsWith(OUTPUTS)) uploaded.set(path.slice(OUTPUTS.length), body);
			if (status === 200 && event) events.push(event);
			if (isIgnored({ method, path, attempt, event })) return;
			if (path !== SOURCE) {
				const answer = uploadAnswer(path);
				return response.writeHead(status, { "content-length": answer.length }).end(answer);
			}
			const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
			const start = Number(range?.[1] ?? 0);
			const end = range?.[2] ? Number(range[2]) + 1 : file.length;
			response.writeHead(status === 200 && range ? 206 : status, {
				"accept-ranges": "bytes",
				"content-length": end - start,
				...(range ? { "content-range": `bytes ${start}-${end - 1}/${file.length}` } : {}),
			});
			if (method === "HEAD") return response.end();
			const diesAt = sourceDiesAt({ method, path, attempt, start });
			if (diesAt === undefined) return response.end(file.subarray(start, end));
			response.write(file.subarray(start, Math.max(start, diesAt)), () => request.socket.destroy());
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const built = buildScript({
		videoId: "v1",
		maxResolution: MaxResolution.P720,
		outputPrefix: "private/video/v1/hls/",
		thumbnailKey: "private/video/v1/thumbnails/thumbnail.jpg",
		plan: planTranscode(SPEC, MaxResolution.P720, { reportsOutputs: true }),
		...scriptOptions,
	});
	// Ten minutes for the app to answer are two seconds here, and so are the minute that the size of the source can take and
	// the thirty seconds that ffmpeg waits for it.
	const script = `${hasRealTools ? "" : FAKE_TOOLS}\n${tools}\n${built}`
		.replaceAll("/tmp/", `${workdir}/`)
		.replaceAll("post_event 600", "post_event 2")
		.replaceAll("-I --max-time 60", "-I --max-time 2")
		.replaceAll("-reconnect_delay_max 30", "-reconnect_delay_max 2");
	const exitCode = await promisify(execFile)("sh", ["-c", script], {
		maxBuffer: 16 * 1024 * 1024,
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
	const input = existsSync(`${workdir}/input`) ? readFileSync(`${workdir}/input`, "utf8") : undefined;
	rmSync(workdir, { recursive: true, force: true });
	const terminal = events.filter(({ event }) => /complete|failed/.test(event));
	return { exitCode, uploaded, events, terminal, input };
}
