/// <reference types="node" />
// Smoke test of the WHOLE runner script with real ffmpeg, against a fake worker on localhost: it serves the source with
// Range requests, takes the uploads and the webhooks. The disk is reported as nearly full, so the source is streamed
// instead of downloaded, and the segments go up while the encode runs. Opt-in (`FFMPEG_SMOKE=1`) like
// ffmpeg.smoke.test.ts.

import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MaxResolution } from "../types";
import { buildScript } from "./script";

const isEnabled = process.env.FFMPEG_SMOKE === "1";
const DOWNLOAD_TOKEN = "download-token";
const UPLOAD_CREDENTIAL = "upload-credential";
const RUN_NAME = "a1b2c3d4e5f6";
const INPUT_KEY = "private/video/v1/raw.mp4";

interface FakeWorker {
	url: string;
	/** Uploaded keys → bytes, in upload order. */
	uploads: Map<string, Buffer>;
	events: Array<Record<string, unknown>>;
	/** Each request for the source: method, Range header and Authorization. */
	sourceReads: Array<{ method: string; range: string; authorization: string }>;
	/** Every request path with its query (the token must never be in one). */
	paths: string[];
	close(): Promise<void>;
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks);
}

function serveSource(source: Buffer, request: IncomingMessage, response: ServerResponse) {
	const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
	const start = range ? Number(range[1]) : 0;
	const end = range?.[2] ? Number(range[2]) : source.length - 1;
	const headers = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Length": end - start + 1 };
	if (!range) {
		response.writeHead(200, headers);
	} else {
		response.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${source.length}` });
	}
	response.end(request.method === "HEAD" ? undefined : source.subarray(start, end + 1));
}

async function startFakeWorker(source: Buffer): Promise<FakeWorker> {
	const worker: Omit<FakeWorker, "url" | "close"> = { uploads: new Map(), events: [], sourceReads: [], paths: [] };
	const server: Server = createServer(async (request, response) => {
		const path = request.url ?? "/";
		worker.paths.push(path);
		const authorization = request.headers.authorization ?? "";
		if (path === `/v1/media/${INPUT_KEY}`) {
			worker.sourceReads.push({ method: request.method ?? "", range: request.headers.range ?? "", authorization });
			if (authorization !== `Bearer ${DOWNLOAD_TOKEN}`) return response.writeHead(401).end();
			return serveSource(source, request, response);
		}
		const body = await readBody(request);
		if (path === "/callback") {
			worker.events.push(JSON.parse(body.toString("utf8")));
			return response.writeHead(200).end("{}");
		}
		if (request.method === "PUT" && path.startsWith("/v1/upload/")) {
			if (authorization !== `Bearer ${UPLOAD_CREDENTIAL}`) return response.writeHead(401).end();
			worker.uploads.set(path.slice("/v1/upload/".length), body);
			return response.writeHead(200, { "Content-Type": "application/json" }).end("{}");
		}
		response.writeHead(404).end();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return {
		...worker,
		url: `http://127.0.0.1:${port}`,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}

describe.skipIf(!isEnabled)("runner script smoke (streamed source, segments uploaded during the encode)", () => {
	let workdir = "";
	let worker: FakeWorker;
	let scriptOutput = "";

	beforeAll(async () => {
		workdir = mkdtempSync(`${tmpdir()}/devultur-script-smoke-`);
		const sourceFile = `${workdir}/source.mp4`;
		execFileSync("ffmpeg", [
			...["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30:duration=24"],
			...["-f", "lavfi", "-i", "sine=frequency=440:duration=24"],
			// moov at the END (no faststart): ffmpeg has to seek over HTTP to read it, as with a phone's raw.
			...["-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", sourceFile],
		]);
		worker = await startFakeWorker(readFileSync(sourceFile));

		const script = [
			// A disk with 1 MB free: the source can't be downloaded, it's streamed.
			"df() { printf 'Filesystem 1024-blocks Used Available Capacity Mounted\\nroot 1 1 1024 1% /\\n'; }",
			buildScript({
				videoId: "v1",
				maxResolution: MaxResolution.P1080,
				outputPrefix: "private/video/v1/hls/",
				thumbnailKey: "private/video/v1/thumbnails/thumbnail.jpg",
			}),
		]
			.join("\n")
			.replaceAll("/tmp/", `${workdir}/`);
		const env = {
			PATH: process.env.PATH ?? "",
			WORKER_URL: worker.url,
			INPUT_KEY,
			DOWNLOAD_TOKEN,
			UPLOAD_CREDENTIAL,
			RESOURCE_SECURITY: "",
			CALLBACK_URL: `${worker.url}/callback`,
			CALLBACK_SECRET: "callback-secret",
			JOB_TICKET: "ticket",
			RUN_NAME,
			TRANSCODE_CPUS: "2",
			TRANSCODE_RUNNER: "smoke",
		};
		const { stdout } = await promisify(execFile)("sh", ["-c", script], { env, maxBuffer: 16 * 1024 * 1024 });
		scriptOutput = stdout;
	}, 240_000);

	afterAll(async () => {
		await worker?.close();
		if (workdir) rmSync(workdir, { recursive: true, force: true });
	});

	it("streams the source with Range requests instead of downloading it, the token only in a header", () => {
		expect(scriptOutput).toContain("[transcode] streaming input from the worker");
		expect(existsSync(`${workdir}/input`)).toBe(false);
		expect(worker.sourceReads.some(({ range }) => range.startsWith("bytes="))).toBe(true);
		expect(worker.sourceReads.every(({ authorization }) => authorization === `Bearer ${DOWNLOAD_TOKEN}`)).toBe(true);
		expect(worker.paths.some((path) => path.includes(DOWNLOAD_TOKEN))).toBe(false);
	});

	it("uploads segments during the encode and still writes a complete, measured ladder", () => {
		const sizes = readFileSync(`${workdir}/segment-sizes`, "utf8").trim().split("\n");
		expect(sizes.length).toBeGreaterThan(0);

		const master = worker.uploads.get("private/video/v1/hls/playlist.m3u8")?.toString("utf8") ?? "";
		const renditions = [...master.matchAll(/^(\w+)\.m3u8$/gm)].map(([, name]) => name);
		expect(renditions).toEqual([`360p_${RUN_NAME}`, `720p_${RUN_NAME}`]);
		expect(master).toMatch(/BANDWIDTH=\d+,AVERAGE-BANDWIDTH=\d+/);
		for (const name of renditions) {
			const playlist = worker.uploads.get(`private/video/v1/hls/${name}.m3u8`)?.toString("utf8") ?? "";
			const segments = playlist.split("\n").filter((line) => line.endsWith(".ts"));
			expect(segments.length).toBeGreaterThan(5);
			for (const segment of segments) {
				expect(worker.uploads.get(`private/video/v1/hls/${segment}`)?.length, segment).toBeGreaterThan(0);
			}
		}
		expect(worker.uploads.has("private/video/v1/thumbnails/thumbnail.jpg")).toBe(true);
		const paths = [...worker.uploads.keys()];
		const after = (name: string) => paths.slice(paths.indexOf(`private/video/v1/hls/${name}.m3u8`) + 1);
		for (const rung of renditions) expect(after(rung).filter((path) => path.includes(`/hls/${rung}_`))).toEqual([]);
		expect(after("playlist").filter((path) => path.includes("/hls/"))).toEqual([]);
	});

	it("ends with transcode.complete", () => {
		expect(worker.events.at(-1)).toMatchObject({ event: "transcode.complete", videoId: "v1" });
		expect(worker.events.some(({ event }) => event === "transcode.failed")).toBe(false);
	});
});
