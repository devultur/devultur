import { MULTIPART_PART_SIZE_BYTES, type SecurityPolicy } from "@devultur/core";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { updateRequestState } from "../request-state";
import type { WorkerApp } from "../types";
import { isDerivedAssetKey } from "./derived-upload";
import { upload } from "./upload";

// Multipart for a transcode output (a large MP4): with no prior pending, the credentialed create builds one for
// the derived asset's fixed key; the rest of the protocol and L4 encryption are the same as a client's large upload.
const MP4_KEY = "private/video/vid1/mp4/main-1080p.mp4";
const PART = MULTIPART_PART_SIZE_BYTES;

function setup(security?: SecurityPolicy) {
	const kv = new Map<string, string>();
	const parts = new Map<number, Uint8Array>();
	const created: Array<{ key: string; options: R2MultipartOptions | undefined }> = [];
	const objects = new Map<string, Uint8Array>();
	const aborted: string[] = [];
	const resume = (key: string, uploadId?: string) => ({
		uploadPart: async (partNumber: number, value: ArrayBuffer | Uint8Array) => {
			parts.set(partNumber, new Uint8Array(value instanceof Uint8Array ? value : new Uint8Array(value)));
			return { partNumber, etag: `etag-${partNumber}` };
		},
		complete: async (completed: Array<{ partNumber: number }>) => {
			const chunks = completed.map((part) => parts.get(part.partNumber) ?? new Uint8Array());
			const bytes = new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
			objects.set(key, bytes);
			return { size: bytes.length };
		},
		abort: async () => void aborted.push(uploadId ?? "up-1"),
	});
	const env = {
		MEDIA_KV: {
			get: async (key: string) => kv.get(key) ?? null,
			put: async (key: string, value: string) => void kv.set(key, value),
			delete: async (key: string) => void kv.delete(key),
		},
		MEDIA_BUCKET: {
			// Empty bucket: the lock check finds nothing to overwrite.
			head: async () => null,
			list: async () => ({ objects: [], truncated: false }),
			createMultipartUpload: async (key: string, options?: R2MultipartOptions) => {
				created.push({ key, options });
				const uploadId = `up-${created.length}`;
				return { uploadId, key, ...resume(key, uploadId) };
			},
			resumeMultipartUpload: resume,
		},
		KEYS_BUCKET: { put: async () => {}, get: async () => null },
	} as unknown as WorkerApp["Bindings"];

	const app = new Hono<WorkerApp>();
	app.use("*", async (context, next) => {
		// The auth layer sets the prefix; the test picks it via a header.
		updateRequestState(context, {
			storagePrefix: context.req.header("x-test-prefix") ?? "prefix-a/",
			...(context.req.header("Authorization") ? { access: { authenticated: true } } : {}),
		});
		if (security) updateRequestState(context, { config: { security: security } });
		await next();
	});
	app.route("/v1/upload", upload);
	const create = (key: string, headers: Record<string, string> = { Authorization: "Bearer svc" }, size = PART + 5) =>
		app.request(
			`http://worker/v1/upload/${key}?multipart=create`,
			{ method: "POST", headers, body: JSON.stringify({ size, contentType: "video/mp4" }) },
			env,
		);
	const send = (query: string, init: RequestInit, headers: Record<string, string> = { Authorization: "Bearer svc" }) =>
		app.request(`http://worker/v1/upload/${MP4_KEY}${query}`, { ...init, headers }, env);
	return { create, send, created, aborted, kv, objects, app, env };
}

describe("derived asset multipart", () => {
	it("recognizes only keys of a video's derived assets", () => {
		expect(isDerivedAssetKey(MP4_KEY)).toBe(true);
		expect(isDerivedAssetKey("public/video/vid1/thumbnails/poster.jpg")).toBe(true);
		expect(isDerivedAssetKey("private/video/class_1.2026/mp4/main-1080p.mp4")).toBe(true);
		expect(isDerivedAssetKey("private/video/vid1/raw/clip.mp4")).toBe(false);
		expect(isDerivedAssetKey("private/video/vid1/mp4/nested/a.mp4")).toBe(false);
		expect(isDerivedAssetKey("private/image/img1/a.jpg")).toBe(false);
	});

	it("with a credential, create builds the fixed key's pending and opens the multipart under the storage prefix", async () => {
		const { create, created, kv } = setup();
		const response = await create(MP4_KEY);
		expect(await response.json()).toEqual({ uploadId: "up-1", partSize: PART, partCount: 2 });
		expect(created[0]?.key).toBe(`prefix-a/${MP4_KEY}`);
		expect(created[0]?.options?.httpMetadata).toMatchObject({ contentType: "video/mp4" });
		// The session lives under the full storage key (with the storage prefix), not under the virtual key.
		expect(JSON.parse(kv.get(`upload-pending:prefix-a/${MP4_KEY}`) ?? "{}")).toMatchObject({
			storageKey: `prefix-a/${MP4_KEY}`,
			multipart: { uploadId: "up-1", size: PART + 5 },
		});
	});

	it("without a credential, or for a key that isn't derived, still requires the pending (404)", async () => {
		const { create, created } = setup();
		expect((await create(MP4_KEY, {})).status).toBe(404);
		expect((await create("private/video/vid1/raw/clip.mp4")).status).toBe(404);
		expect(created).toHaveLength(0);
	});

	it("with a credential, the parts and complete follow the session without a pending id", async () => {
		const { create, send, objects } = setup();
		await create(MP4_KEY);
		const first = await send("?uploadId=up-1&partNumber=1", { method: "PUT", body: new Uint8Array(PART) });
		const second = await send("?uploadId=up-1&partNumber=2", { method: "PUT", body: new Uint8Array(5) });
		expect([first.status, second.status]).toEqual([200, 200]);
		const done = await send("?multipart=complete", {
			method: "POST",
			body: JSON.stringify({
				uploadId: "up-1",
				parts: [
					{ partNumber: 1, etag: "etag-1" },
					{ partNumber: 2, etag: "etag-2" },
				],
			}),
		});
		expect(done.status).toBe(200);
		expect(objects.get(`prefix-a/${MP4_KEY}`)?.length).toBe(PART + 5);
	});

	it("a storage prefix's session is unreachable from another prefix or a request without a credential (404)", async () => {
		const { create, send } = setup();
		await create(MP4_KEY);
		const otherCaller = await send(
			"?uploadId=up-1&partNumber=2",
			{ method: "PUT", body: new Uint8Array(5) },
			{ Authorization: "Bearer svc", "x-test-prefix": "prefix-b/" },
		);
		const anonymous = await send("?uploadId=up-1&partNumber=2", { method: "PUT", body: new Uint8Array(5) }, {});
		expect([otherCaller.status, anonymous.status]).toEqual([404, 404]);
	});

	it("a retry of the create goes on with the same session", async () => {
		const { create, created } = setup();
		await create(MP4_KEY);
		expect(await (await create(MP4_KEY)).json()).toMatchObject({ uploadId: "up-1" });
		expect(created).toHaveLength(1);
	});

	it.each([
		["another size", "Bearer svc", PART * 2],
		["another credential", "Bearer other-job", PART + 5],
	])("a session that a dead job left isn't the one of a job with %s", async (_what, Authorization, size) => {
		const { create, send, created, aborted } = setup();
		await create(MP4_KEY);
		expect(await (await create(MP4_KEY, { Authorization }, size)).json()).toMatchObject({ uploadId: "up-2" });
		expect(aborted).toEqual(["up-1"]);
		expect(created).toHaveLength(2);
		const body = new Uint8Array(size - PART);
		const part = await send("?uploadId=up-2&partNumber=2", { method: "PUT", body }, { Authorization });
		expect(part.status).toBe(200);
		const stale = await send("?uploadId=up-1&partNumber=2", { method: "PUT", body }, { Authorization });
		expect(stale.status).toBe(404);
	});

	it("writes the session's key in KV once: Cloudflare takes one write a second for each", async () => {
		const { create, env } = setup();
		await create(MP4_KEY);
		const kv = env.MEDIA_KV;
		const put = vi.spyOn(kv, "put");
		const remove = vi.spyOn(kv, "delete");
		await create(MP4_KEY, undefined, PART * 2);
		expect(put).toHaveBeenCalledOnce();
		expect(remove).not.toHaveBeenCalled();
	});

	it("doesn't bring back the session it replaced when KV still reads it", async () => {
		const { create, kv, env, aborted } = setup();
		await create(MP4_KEY);
		const sessionKey = `upload-pending:prefix-a/${MP4_KEY}`;
		const earlier = kv.get(sessionKey);
		vi.spyOn(env.MEDIA_KV, "get").mockImplementation((async () => earlier) as never);
		expect(await (await create(MP4_KEY, undefined, PART * 2)).json()).toMatchObject({ uploadId: "up-2" });
		expect(aborted).toEqual(["up-1"]);
		expect(JSON.parse(kv.get(sessionKey) ?? "{}")).toMatchObject({ multipart: { uploadId: "up-2" } });
	});

	it("keeps the session in progress when a create isn't valid", async () => {
		const { create, kv, aborted } = setup();
		await create(MP4_KEY);
		expect((await create(MP4_KEY, undefined, -1)).status).toBe(400);
		expect(aborted).toEqual([]);
		expect(kv.get(`upload-pending:prefix-a/${MP4_KEY}`)).toContain("up-1");
	});

	it("a small output doesn't take the security and expiration of a session that was left", async () => {
		const { create, send, kv, env } = setup();
		await create(MP4_KEY);
		const sessionKey = `upload-pending:prefix-a/${MP4_KEY}`;
		const session = JSON.parse(kv.get(sessionKey) ?? "{}");
		kv.set(sessionKey, JSON.stringify({ ...session, security: { encrypt: false }, expiresAt: 1 }));
		const put = vi.fn(async () => ({ etag: "e" }));
		Object.assign(env.MEDIA_BUCKET, { put });
		const body = new Uint8Array(5);
		const Authorization = "Bearer svc";
		const sent = await send("", { method: "PUT", body }, { Authorization, "Content-Type": "video/mp4" });
		expect(sent.status).toBe(200);
		const [, , options] = put.mock.calls[0] as unknown as [string, unknown, R2PutOptions];
		expect(options.customMetadata).not.toHaveProperty("security");
		expect(options.customMetadata).not.toHaveProperty("expiresAt");
		// Nor does another job find it later.
		expect(kv.has(sessionKey)).toBe(false);
	});

	it("a session from before encryption was turned on isn't the one of an encrypted output", async () => {
		const { create, created, aborted } = setup();
		await create(MP4_KEY);
		const headers = { Authorization: "Bearer svc", "X-Devultur-Resource-Security": JSON.stringify({ encrypt: true }) };
		expect(await (await create(MP4_KEY, headers)).json()).toMatchObject({ uploadId: "up-2" });
		expect(created[1]?.options?.customMetadata?.enc).toBeTruthy();
		expect(aborted).toEqual(["up-1"]);
	});

	it.each([
		["deletes", async () => {}, 1],
		["keeps", async () => Promise.reject(new Error("R2 failed")), 0],
	])("%s the key of the session it replaced, depending on whether its upload was aborted", async (_what, abort, times) => {
		const { create, env } = setup({ encrypt: true });
		await create(MP4_KEY);
		const remove = vi.fn(async () => {});
		Object.assign(env.KEYS_BUCKET as R2Bucket, { delete: remove });
		Object.assign(env.MEDIA_BUCKET, { resumeMultipartUpload: () => ({ abort }) });
		await create(MP4_KEY, undefined, PART * 2);
		expect(remove).toHaveBeenCalledTimes(times);
	});

	it("doesn't go on with the session of another credential that got there at the same time", async () => {
		const { create, kv, env } = setup();
		const sessionKey = `upload-pending:prefix-a/${MP4_KEY}`;
		await create(MP4_KEY, { Authorization: "Bearer other-job" });
		const other = kv.get(sessionKey);
		kv.delete(sessionKey);
		// Nothing when it asks, and the other job's once it has stored its own.
		const reads = [null, other];
		vi.spyOn(env.MEDIA_KV, "get").mockImplementation((async () => reads.shift() ?? other) as never);
		expect(await (await create(MP4_KEY)).json()).toMatchObject({ uploadId: "up-2" });
	});

	it("starts a new session although R2 had already dropped the one that was left", async () => {
		const { create, env } = setup();
		await create(MP4_KEY);
		Object.assign(env.MEDIA_BUCKET, {
			resumeMultipartUpload: () => ({ abort: async () => Promise.reject(new Error("no such upload")) }),
		});
		expect(await (await create(MP4_KEY, undefined, PART * 2)).json()).toMatchObject({ uploadId: "up-2" });
	});

	it("a private MP4 with encrypt on ends up encrypted (L4) just like a client's large upload", async () => {
		const { create, created } = setup({ encrypt: true });
		await create(MP4_KEY);
		expect(created[0]?.options?.customMetadata?.enc).toBeTruthy();
	});
});
