/// <reference types="node" />
// The EXIT trap's `transcode.failed`, run for real: `sh` and `curl` against a worker that answers 503 to the first
// attempt, as during a blip. Without a retry the failure is lost and the video stays "transcoding".
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { MaxResolution } from "../types";
import { buildScript } from "./script";

let workdir = "";

afterEach(() => {
	if (workdir) rmSync(workdir, { recursive: true, force: true });
});

describe("the EXIT trap's transcode.failed", () => {
	it("is retried when the worker answers 503", async () => {
		workdir = mkdtempSync(`${tmpdir()}/transcode-failed-`);
		const failures: number[] = [];
		const server = createServer((request, response) => {
			let body = "";
			request.on("data", (chunk) => (body += chunk));
			request.on("end", () => {
				if (!body.includes('"transcode.failed"')) return response.writeHead(200).end("{}");
				failures.push(failures.length === 0 ? 503 : 200);
				response.writeHead(failures.at(-1) ?? 200).end("{}");
			});
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const script = [
			// The first command after the trap fails: the job dies at `starting`, before any download or encode.
			"mkdir() { return 1; }",
			buildScript({
				videoId: "v1",
				maxResolution: MaxResolution.P720,
				outputPrefix: "private/video/v1/hls/",
				thumbnailKey: "private/video/v1/thumbnails/thumbnail.jpg",
			}),
		]
			.join("\n")
			.replaceAll("/tmp/", `${workdir}/`);
		const env = {
			PATH: process.env.PATH ?? "",
			CALLBACK_URL: `http://127.0.0.1:${port}/callback`,
			CALLBACK_SECRET: "callback-secret",
			JOB_TICKET: "ticket",
		};

		const run = await promisify(execFile)("sh", ["-c", script], { env }).catch((error: { code?: number }) => error);
		await new Promise((resolve) => server.close(resolve));

		expect((run as { code?: number }).code).not.toBe(0);
		expect(failures).toEqual([503, 200]);
	}, 30_000);
});
