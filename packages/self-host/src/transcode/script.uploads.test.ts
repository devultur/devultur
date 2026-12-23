/// <reference types="node" />
// The whole runner script, run for real with `sh` and `curl` against a fake worker, with an ffmpeg that writes fixed
// files. What matters is what happens when the worker refuses something: the worker deletes the original of a job that
// reports itself complete, so a job with an output missing must never do it.
import type { TranscodeSpec } from "@devultur/core";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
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
	'ffprobe() { if grep -q broken /tmp/input; then return 1; fi; case "$*" in *format=duration*) echo 10 ;; *width,height*) echo 1280,720 ;; esac; }',
].join("\n");

let workdir = "";
afterEach(() => {
	if (workdir) rmSync(workdir, { recursive: true, force: true });
});

interface TerminalEvent {
	event: string;
	error?: string;
	reason?: string;
	retriable?: boolean;
}

const DROPPED = 0;
const ok = () => 200;

/** Runs a job against a worker that answers each request with that status, or drops the connection. */
async function runJob(statusOf: (path: string, attempt: number, event?: string) => number, source = "clip") {
	workdir = mkdtempSync(`${tmpdir()}/transcode-uploads-`);
	const attempts = new Map<string, number>();
	const uploaded = new Set<string>();
	const terminal: TerminalEvent[] = [];
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (chunk) => (body += chunk));
		request.on("end", () => {
			const path = request.url ?? "";
			const event = path === "/callback" ? (JSON.parse(body) as TerminalEvent) : undefined;
			const attempt = (attempts.get(path) ?? 0) + 1;
			attempts.set(path, attempt);
			const status = statusOf(path, attempt, event?.event);
			if (status === DROPPED) return request.socket.destroy();
			if (status === 200 && path.startsWith(OUTPUTS)) uploaded.add(path.slice(OUTPUTS.length));
			if (status === 200 && /complete|failed/.test(event?.event ?? "")) terminal.push(event as TerminalEvent);
			response.writeHead(status).end(path === SOURCE ? source : "{}");
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const script = `${FAKE_TOOLS}\n${buildScript({
		videoId: "v1",
		maxResolution: MaxResolution.P720,
		outputPrefix: "private/video/v1/hls/",
		thumbnailKey: "private/video/v1/thumbnails/thumbnail.jpg",
		plan: PLAN,
	})}`.replaceAll("/tmp/", `${workdir}/`);
	const env = {
		PATH: process.env.PATH ?? "",
		WORKER_URL: url,
		INPUT_KEY: SOURCE.slice("/v1/media/".length),
		CALLBACK_URL: `${url}/callback`,
	};
	const run = await promisify(execFile)("sh", ["-c", script], { env }).then(
		() => 0,
		(error: { code: number }) => error.code,
	);
	await new Promise((resolve) => server.close(resolve));
	return { exitCode: run, uploaded: [...uploaded].sort(), terminal };
}

const isOneOf = (path: string, output: string) => path.startsWith(`${OUTPUTS}${output}`);

describe("a job reports itself complete", () => {
	it("when the worker took every output", async () => {
		const { exitCode, uploaded, terminal } = await runJob(ok);
		expect(exitCode).toBe(0);
		expect(terminal.map(({ event }) => event)).toEqual(["transcode.complete"]);
		expect(uploaded).toEqual([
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
		const { exitCode, terminal } = await runJob((path) => (isOneOf(path, output) ? 403 : 200));
		expect(exitCode).not.toBe(0);
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "internal", retriable: true }]);
		expect(terminal[0]?.error).toContain("at uploading");
	});

	it("also after a blip, by sending the output again", async () => {
		const blip = (path: string, attempt: number) => (isOneOf(path, "thumbnails/") && attempt === 1 ? 503 : 200);
		const { uploaded, terminal } = await runJob(blip);
		expect(terminal.map(({ event }) => event)).toEqual(["transcode.complete"]);
		expect(uploaded).toContain("thumbnails/poster.jpg");
	}, 20_000);

	it("although no progress event got through", async () => {
		const { terminal } = await runJob((_path, _attempt, event) =>
			/progress|started/.test(event ?? "") ? DROPPED : 200,
		);
		expect(terminal.map(({ event }) => event)).toEqual(["transcode.complete"]);
	});
});

describe("a job without a source it can encode", () => {
	it("is worth another try when the worker didn't serve it", async () => {
		const { terminal } = await runJob((path) => (path === SOURCE ? 404 : 200));
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "internal", retriable: true }]);
	});

	it("isn't when the file is no video", async () => {
		const { terminal } = await runJob(ok, "broken");
		expect(terminal).toMatchObject([{ event: "transcode.failed", reason: "invalid_input", retriable: false }]);
	});
});
