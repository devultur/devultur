/// <reference types="node" />
// Runs the whole runner script for real, with `sh` and `curl`, against a fake worker on localhost. ffmpeg and ffprobe are
// fakes that write fixed files, unless the test asks for the real ones.
import type { TranscodeSpec } from "@devultur/core";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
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
const SPEC = { hls: { rungs: ["720p"] }, mp4: { rungs: ["720p"] }, perTitle: false } satisfies TranscodeSpec;

// `ffmpeg` leaves one file of each kind, says it encoded `FAKE_ENCODED_US` and logs `FAKE_LOG`. `ffprobe` reads any source but
// a "broken" one as a 720p clip, with the length `FAKE_HEADER` says and the packets in `FAKE_PACKETS`, and logs
// `FAKE_MEASURE_LOG` when it lists them.
const FAKE_TOOLS = [
	"sleep() { :; }",
	// Their warnings, in the file they are told.
	`report() { REPORT=\${FFREPORT#file=}; [ -z "$REPORT" ] || echo "$1" > "\${REPORT%:level=24}"; }`,
	`ffmpeg() {
  for OUT in output/720p_000.ts mp4/main-720p.mp4 storyboard/sprite-0.jpg poster.jpg thumbnail.jpg; do echo media > /tmp/$OUT; done
  printf '#EXTINF:2.0,\\n720p_000.ts\\n' > /tmp/output/720p.m3u8
  report "$FAKE_LOG"
  printf "out_time_us=N/A\\nout_time_us=\${FAKE_ENCODED_US-10000000}\\nprogress=end\\n" > /tmp/ffmpeg_progress
}`,
	`ffprobe() {
  if grep -qs broken /tmp/input; then return 1; fi
  case "$*" in
    *format=duration*) echo "\${FAKE_HEADER-10}" ;;
    *packet=*) printf "$FAKE_PACKETS"; report "$FAKE_MEASURE_LOG" ;;
    *width,height*) echo 1280,720 ;;
  esac
}`,
].join("\n");

export interface RunnerEvent {
	event: string;
	phase?: string;
	duration?: number;
	error?: string;
	reason?: string;
	retriable?: boolean;
}

export interface WorkerRequest {
	method: string;
	path: string;
	/** 1 the first time this method and path are asked for. */
	attempt: number;
	event?: RunnerEvent;
}

export interface JobOptions extends Partial<Pick<BuildScriptOptions, "plan" | "multipartThresholdBytes">> {
	/** What the worker answers to each request: 200 when absent. `DROPPED` cuts the connection. */
	statusOf?: (request: WorkerRequest) => number;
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

/** Runs one job. `uploaded` has what the worker took, by path after `OUTPUTS`. */
export async function runJob(options: JobOptions = {}) {
	const {
		statusOf = () => 200,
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
			if (status === DROPPED) return request.socket.destroy();
			if (status === 200 && path.startsWith(OUTPUTS)) uploaded.set(path.slice(OUTPUTS.length), body);
			if (status === 200 && event) events.push(event);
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
			response.end(method === "HEAD" ? undefined : file.subarray(start, end));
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
	// Retries wait the shortest curl allows without backing off, and the tests run at once: most of them only wait.
	const script = `${hasRealTools ? "" : FAKE_TOOLS}\n${tools}\n${built}`
		.replaceAll("/tmp/", `${workdir}/`)
		.replaceAll(/--retry-delay \d/g, "--retry-delay 1");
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
	rmSync(workdir, { recursive: true, force: true });
	const terminal = events.filter(({ event }) => /complete|failed/.test(event));
	return { exitCode, uploaded, events, terminal };
}
