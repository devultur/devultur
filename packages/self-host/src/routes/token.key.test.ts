import { beforeAll, describe, expect, it, vi } from "vitest";
import { type MemoryBucket, memoryBucket, putEncrypted, sampleJpeg, servedSize } from "../image/test-support";
import { createWorker, defaultPlugins, type WorkerPlugin } from "../index";
import type { CredentialRequest } from "../plugin-hooks";
import { WORKER_SECRETS, withWorkerAuth } from "../plugins/worker-secret-auth-test-env";
import { type Json, updateRequestState } from "../request-state";

// `POST /v1/token` with a `key`, end to end: what the route signs, and what the delivery gate then opens with it.

vi.mock("../image/wasm-modules", async () => (await import("../image/test-support")).diskWasmModules());

const VIDEO_KEY = "private/video/v1/raw/clip.mp4";
const IMAGE_KEY = "private/image/i1/photo.jpg";
const ASSET_KEY = "private/asset/exports/a.zip";
const ROOT = "acme/";
const HLS_KEY_ID = "hlskey";
const PLAYLIST = [
	"#EXTM3U",
	`#EXT-X-KEY:METHOD=AES-128,URI="${HLS_KEY_ID}.key"`,
	"seg-0.ts",
	"#EXT-X-ENDLIST",
	"",
].join("\n");
const STORYBOARD = "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nsprite-0.jpg#xywh=0,0,160,90\n";

const text = (value: string) => new TextEncoder().encode(value);

let mediaBucket: MemoryBucket;
let keysBucket: MemoryBucket;

beforeAll(async () => {
	mediaBucket = memoryBucket();
	keysBucket = memoryBucket();
	const store = (key: string, bytes: Uint8Array, contentType: string) =>
		mediaBucket.put(`${ROOT}${key}`, bytes, { httpMetadata: { contentType } });
	await store(VIDEO_KEY, text("raw"), "video/mp4");
	await store("private/video/v1/hls/playlist.m3u8", text(PLAYLIST), "application/vnd.apple.mpegurl");
	await store("private/video/v1/hls/seg-0.ts", text("segment"), "video/mp2t");
	await store("private/video/v1/thumbnails/poster.jpg", text("poster"), "image/jpeg");
	await store("private/video/v1/captions/en.vtt", text("WEBVTT\n"), "text/vtt");
	await store("private/video/v1/storyboard/sprite-0.jpg", text("sprite"), "image/jpeg");
	await putEncrypted(
		mediaBucket,
		keysBucket,
		`${ROOT}private/video/v1/storyboard/storyboard.vtt`,
		text(STORYBOARD),
		"text/vtt",
	);
	await keysBucket.put(`${ROOT}private/video/v1/hls/${HLS_KEY_ID}`, new Uint8Array(16).fill(7));
	await keysBucket.put(`${ROOT}private/video/v10/hls/${HLS_KEY_ID}`, new Uint8Array(16).fill(9));
	await store("private/video/v10/hls/playlist.m3u8", text(PLAYLIST), "application/vnd.apple.mpegurl");
	await store("private/video/v2/hls/playlist.m3u8", text(PLAYLIST), "application/vnd.apple.mpegurl");
	await store(IMAGE_KEY, await sampleJpeg(96, 64), "image/jpeg");
	await store("private/image/i10/photo.jpg", await sampleJpeg(96, 64), "image/jpeg");
	await store(ASSET_KEY, text("0123456789"), "application/zip");
	await store(`${ASSET_KEY}.bak`, text("backup"), "application/zip");
	await store("private/asset/exports/a.zip2/b.zip", text("other"), "application/zip");
});

const underRoot: WorkerPlugin = {
	name: "under-root",
	middleware: {
		afterAuth: [
			async (context, next) => {
				updateRequestState(context, { storagePrefix: ROOT });
				await next();
			},
		],
	},
};

const executionCtx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;

function send(path: string, init: RequestInit = {}, ...plugins: WorkerPlugin[]) {
	const worker = createWorker({ plugins: [...defaultPlugins(), underRoot, ...plugins] });
	const env = {
		DELIVERY_SIGN_SECRET: "delivery-secret",
		MEDIA_BUCKET: mediaBucket,
		KEYS_BUCKET: keysBucket,
		...WORKER_SECRETS,
	};
	return worker.request(`https://media.test${path}`, init, env as never, executionCtx);
}

function issue(body: Record<string, unknown>, ...plugins: WorkerPlugin[]) {
	const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
	return send("/v1/token", withWorkerAuth(init), ...plugins);
}

async function tokenFor(key: string, ...plugins: WorkerPlugin[]): Promise<string> {
	const response = await issue({ userId: "u1", key }, ...plugins);
	expect(response.status).toBe(200);
	return ((await response.json()) as { token: string }).token;
}

const claimsOf = (token: string) => JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));

/** Asks for `key` with `token`; `query` goes before the token. */
const read = (key: string, token: string, { query = "", headers = {} } = {}) =>
	send(`/v1/media/${key}?${query ? `${query}&` : ""}token=${token}`, { headers });

async function expectRejected(key: string, token: string) {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const response = await read(key, token);
	expect(response.status, key).toBe(403);
	expect(await response.json()).toEqual({ error: "Token rejected", code: "token_rejected" });
	expect(warn).toHaveBeenCalledWith(expect.stringContaining("(resource)"));
	warn.mockRestore();
}

describe("a viewer token for one media, at the delivery gate", () => {
	it("plays a video: playlist, the segments and HLS key it lists, poster and captions", async () => {
		const token = await tokenFor(VIDEO_KEY);
		const folder = "/v1/media/private/video/v1/hls";
		const playlist = await (await read("private/video/v1/hls/playlist.m3u8", token)).text();
		const segment = playlist.split("\n").find((line) => line.startsWith("seg-0.ts"));
		const hlsKey = /URI="([^"]+)"/.exec(playlist)?.[1];
		expect(segment).toBe(`seg-0.ts?token=${token}`);
		expect(hlsKey).toBe(`${HLS_KEY_ID}.key?token=${token}`);

		expect(await (await send(`${folder}/${segment}`)).text()).toBe("segment");
		const keyResponse = await send(`${folder}/${hlsKey}`);
		expect(keyResponse.status).toBe(200);
		expect([...new Uint8Array(await keyResponse.arrayBuffer())]).toEqual(new Array(16).fill(7));
		for (const path of ["raw/clip.mp4", "thumbnails/poster.jpg", "captions/en.vtt"]) {
			expect((await read(`private/video/v1/${path}`, token)).status, path).toBe(200);
		}
	});

	it("loads a video's encrypted storyboard and the sprites it lists", async () => {
		const token = await tokenFor(VIDEO_KEY);
		const storyboard = await (await read("private/video/v1/storyboard/storyboard.vtt", token)).text();
		expect(storyboard).toContain(`sprite-0.jpg?token=${token}#xywh=0,0,160,90`);
		expect((await send(`/v1/media/private/video/v1/storyboard/sprite-0.jpg?token=${token}`)).status).toBe(200);
	});

	it("doesn't open another video, nor one whose id starts the same, nor its HLS key", async () => {
		const token = await tokenFor(VIDEO_KEY);
		await expectRejected("private/video/v2/hls/playlist.m3u8", token);
		await expectRejected("private/video/v10/hls/playlist.m3u8", token);
		await expectRejected(`private/video/v10/hls/${HLS_KEY_ID}.key`, token);
		await expectRejected(IMAGE_KEY, token);
		await expectRejected(ASSET_KEY, token);
	});

	it("opens an image and its transforms, not another image's", async () => {
		const token = await tokenFor(IMAGE_KEY);
		expect((await read(IMAGE_KEY, token)).status).toBe(200);
		const small = await read(IMAGE_KEY, token, { query: "w=48&format=jpeg" });
		expect(small.status).toBe(200);
		expect(await servedSize(small)).toEqual({ width: 48, height: 32 });
		await expectRejected("private/image/i10/photo.jpg", token);
	});

	it("opens exactly one asset, with ranges, and none of its neighbours", async () => {
		const token = await tokenFor(ASSET_KEY);
		expect(await (await read(ASSET_KEY, token)).text()).toBe("0123456789");
		const range = await read(ASSET_KEY, token, { headers: { Range: "bytes=2-4" } });
		expect(range.status).toBe(206);
		expect(await range.text()).toBe("234");
		await expectRejected(`${ASSET_KEY}.bak`, token);
		await expectRejected("private/asset/exports/a.zip2/b.zip", token);
	});

	it("without a key still opens everything under the storage prefix", async () => {
		const response = await issue({ userId: "u1" });
		const { token } = (await response.json()) as { token: string };
		expect((await read(ASSET_KEY, token)).status).toBe(200);
		expect((await read(IMAGE_KEY, token)).status).toBe(200);
	});
});

describe("POST /v1/token with a key", () => {
	it("repeats the key, and signs it next to `aud`", async () => {
		const body = (await (await issue({ userId: "u1", key: VIDEO_KEY })).json()) as { token: string; key: string };
		expect(body.key).toBe(VIDEO_KEY);
		expect(claimsOf(body.token)).toMatchObject({ aud: "acme", res: "video/v1/", sub: "u1" });
		expect(claimsOf(await tokenFor(ASSET_KEY))).toMatchObject({ aud: "acme", res: "asset/exports/a.zip$" });
	});

	it("answers no `key` and signs no `res` when none was asked for", async () => {
		const body = (await (await issue({ userId: "u1" })).json()) as { token: string };
		expect(body).not.toHaveProperty("key");
		expect(claimsOf(body.token)).not.toHaveProperty("res");
	});

	it.each([
		"",
		"private/image/../video/v1/raw/clip.mp4",
		"image/i1/photo.jpg",
		"private/video",
		"private/video/v1/",
		"private/asset/exports/",
		null,
		7,
		{},
	])("refuses the key %j with 400, before asking any plugin", async (key) => {
		const issueCredential = vi.fn(() => ({ allow: true as const }));
		const response = await issue({ userId: "u1", key }, { name: "spy", issueCredential });
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ code: "invalid_key" });
		expect(issueCredential).not.toHaveBeenCalled();
	});
});

describe("a public media's key", () => {
	it.each([
		// The same path exists as a private file, which a token bound without the visibility would open.
		["an asset", "public/asset/exports/a.zip"],
		["a generated key", "public/video/v1/raw/clip.mp4"],
	])("gives no token for %s, and says that it needs none", async (_label, key) => {
		const response = await issue({ userId: "u1", key });
		expect(response.status).toBe(400);
		const body = (await response.json()) as { error: string; code: string };
		expect(body.code).toBe("invalid_key");
		expect(body.error).toMatch(/public media's, which needs no token/);
		expect(body).not.toHaveProperty("token");
	});
});

describe("a viewer token's key and the plugins' `res` claim", () => {
	const claiming = (res: Json, name = "claiming"): WorkerPlugin => ({
		name,
		issueCredential: () => ({ allow: true, claims: { res } }),
	});

	it("gives the hook the media without its visibility: a folder, or a file with no trailing slash", async () => {
		const requests: CredentialRequest[] = [];
		const recording: WorkerPlugin = {
			name: "recording",
			issueCredential: (_context, request) => {
				requests.push(request);
				return { allow: true };
			},
		};
		await tokenFor(VIDEO_KEY, recording);
		await tokenFor(ASSET_KEY, recording);
		await issue({ userId: "u1" }, recording);
		expect(requests.map(({ path }) => path)).toEqual(["video/v1/", "asset/exports/a.zip", undefined]);
		expect(requests[2]).not.toHaveProperty("path");
	});

	it.each([
		["wider", VIDEO_KEY, "video/", "video/v1/"],
		["equal", VIDEO_KEY, "video/v1/", "video/v1/"],
		["narrower", VIDEO_KEY, "video/v1/hls/", "video/v1/hls/"],
		["wider than an asset", ASSET_KEY, "asset/exports/", "asset/exports/a.zip$"],
		["the hook's own `path` for an asset", ASSET_KEY, "asset/exports/a.zip", "asset/exports/a.zip$"],
	])("signs the narrower of the two when the claim is %s", async (_label, key, claimed, signed) => {
		const token = await tokenFor(key, claiming(claimed));
		expect(claimsOf(token)).toMatchObject({ res: signed, aud: "acme" });
	});

	it("keeps a plugin's narrower claim at the gate", async () => {
		const token = await tokenFor(VIDEO_KEY, claiming("video/v1/hls/"));
		expect((await read("private/video/v1/hls/seg-0.ts", token)).status).toBe(200);
		await expectRejected(VIDEO_KEY, token);
	});

	it.each([
		["another media", "video/v2/"],
		["an id that starts the same", "video/v10/"],
		["a value that isn't a string", ["video/v1/"]],
	])("refuses with 403 when the plugin allows only %s", async (_label, claimed) => {
		const response = await issue({ userId: "u1", key: VIDEO_KEY }, claiming(claimed));
		expect(response.status).toBe(403);
		const body = await response.json();
		expect(body).toMatchObject({ code: "prefix_escalation" });
		expect(body).not.toHaveProperty("token");
	});

	it("leaves the plugin's claim as it is when no key was asked for", async () => {
		const { token } = (await (await issue({ userId: "u1" }, claiming("video/"))).json()) as { token: string };
		expect(claimsOf(token).res).toBe("video/");
	});
});
