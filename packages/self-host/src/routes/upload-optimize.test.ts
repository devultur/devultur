// `optimize` on upload, end to end in Node with the same `.wasm` files as the Worker: what's stored is the optimized image,
// and nothing is left of the uploaded one.
import { type ImageOptimization, sha256Hex as sha256Of } from "@devultur/core";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type ExportsWorkerOptions, exportsWorker } from "../exports-test-harness";
import { readImageDimensions } from "../image/dimensions";
import { sampleJpeg } from "../image/test-support";
import { PLUGIN_HOOKS_VARIABLE, type PluginHooks } from "../plugin-hooks";

vi.mock("../image/wasm-modules", async () => (await import("../image/test-support")).diskWasmModules());

const WEBP: ImageOptimization = { format: "webp", maxWidth: 48 };

let photo: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
	photo = await sampleJpeg(96, 64);
});
afterEach(() => vi.restoreAllMocks());

interface UploadOptions {
	optimize?: unknown;
	bytes?: Uint8Array<ArrayBuffer>;
	contentType?: string;
	request?: Record<string, unknown>;
	worker?: ExportsWorkerOptions;
	env?: Record<string, unknown>;
}

async function upload(options: UploadOptions = {}) {
	const { bytes = photo, contentType = "image/jpeg" } = options;
	const worker = exportsWorker(options.worker);
	Object.assign(worker.env, options.env);
	const created = await worker.postJson("/v1/upload", {
		filename: "logo.jpg",
		contentType,
		...("optimize" in options ? { optimize: options.optimize } : {}),
		...options.request,
	});
	if (created.status !== 200) return { worker, created, answer: null, stored: undefined, key: "" };
	const { key, uploadUrl } = (await created.json()) as { key: string; uploadUrl: string };
	const headers = { "Content-Type": contentType };
	const put = await worker.send(uploadUrl, { method: "PUT", body: bytes, headers });
	expect(put.status).toBe(200);
	const answer = (await put.json()) as Record<string, unknown>;
	return { worker, created, answer, key, stored: worker.mediaBucket.objects.get(`prefix-a/${key}`) };
}

describe("an image uploaded with optimize", () => {
	it.each(["webp", "avif"] as const)("is stored as %s, scaled down, with its own size and sha256", async (format) => {
		const { answer, stored, worker, key } = await upload({ optimize: { format, maxWidth: 48 } });

		const contentType = `image/${format}`;
		expect(stored?.httpMetadata.contentType).toBe(contentType);
		expect(readImageDimensions(stored!.bytes, contentType)).toEqual({ width: 48, height: 32 });
		const sha256 = await sha256Of(stored!.bytes as Uint8Array<ArrayBuffer>);
		expect(answer).toMatchObject({
			key,
			contentType,
			sha256,
			size: stored?.bytes.byteLength,
			optimized: true,
			receivedSize: photo.byteLength,
		});
		expect(stored?.customMetadata).toMatchObject({ sha256, imageWidth: "48", imageHeight: "32" });
		expect(stored?.httpMetadata.contentDisposition).toContain(`logo.${format}`);
		expect([...worker.mediaBucket.objects.keys()]).toEqual([`prefix-a/${key}`]);
	});

	it("isn't enlarged", async () => {
		const { stored } = await upload({ optimize: { format: "webp", maxWidth: 4000, maxHeight: 4000 } });
		expect(readImageDimensions(stored!.bytes, "image/webp")).toEqual({ width: 96, height: 64 });
	});

	it("is checked against the sha256 of what was sent", async () => {
		const sha256 = await sha256Of(photo);
		const { answer } = await upload({ optimize: WEBP, request: { sha256 } });
		expect(answer).toMatchObject({ optimized: true });
		expect(answer?.sha256).not.toBe(sha256);
	});

	it("is encrypted after it's optimized", async () => {
		const { worker, key, stored } = await upload({
			optimize: WEBP,
			worker: { security: { encrypt: true }, ownerAccess: true },
			request: { visibility: "private" },
		});
		expect(stored?.customMetadata.enc).toBeTruthy();
		expect(readImageDimensions(stored!.bytes, "image/webp")).toBeNull();
		const served = await worker.send(`/v1/media/${key}`);
		expect(served.headers.get("Content-Type")).toBe("image/webp");
		expect(readImageDimensions(new Uint8Array(await served.arrayBuffer()), "image/webp")).toMatchObject({ width: 48 });
	});

	it("goes to Cloudflare Images when it doesn't fit in the Worker, and the binding is there", async () => {
		const output = vi.fn(async (_options: unknown) => ({ response: () => new Response("a small webp") }));
		const transform = vi.fn((_options: unknown) => ({ output }));
		const IMAGES = { input: () => ({ transform }) };
		const { answer, stored } = await upload({
			optimize: { ...WEBP, quality: 70 },
			env: { IMAGES, IMAGE_TRANSFORMS_MAX_MEGAPIXELS: "0.001" },
		});
		expect(transform).toHaveBeenCalledWith({ width: 48, fit: "scale-down" });
		expect(output).toHaveBeenCalledWith({ format: "image/webp", quality: 70 });
		expect(answer).toMatchObject({ optimized: true, contentType: "image/webp" });
		expect(new TextDecoder().decode(stored?.bytes)).toBe("a small webp");
	});
});

describe("an image that can't be optimized is stored as it came", () => {
	const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>') as Uint8Array<ArrayBuffer>;
	const GIF = new TextEncoder().encode("GIF89a\x01\x00\x01\x00\x00\x00\x00") as Uint8Array<ArrayBuffer>;

	it.each<[string, UploadOptions]>([
		["format", { bytes: SVG, contentType: "image/svg+xml" }],
		["format", { bytes: GIF, contentType: "image/gif" }],
		["too_large", { env: { IMAGE_TRANSFORMS_MAX_MEGAPIXELS: "0.001" } }],
		["failed", { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) }],
	])("%s", async (reason, options) => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { answer, stored } = await upload({ optimize: WEBP, ...options });
		const contentType = options.contentType ?? "image/jpeg";
		expect(answer).toMatchObject({ optimized: false, reason, contentType });
		expect(stored?.httpMetadata.contentType).toBe(contentType);
		expect(stored?.bytes).toEqual(options.bytes ?? photo);
	});

	it("already_optimal: the same format and size, and not one byte less", async () => {
		const small = await upload({ optimize: { ...WEBP, quality: 10 } });
		const bytes = small.stored!.bytes as Uint8Array<ArrayBuffer>;
		const again = await upload({ optimize: { ...WEBP, quality: 100 }, bytes, contentType: "image/webp" });
		expect(again.answer).toMatchObject({ optimized: false, reason: "already_optimal" });
		expect(again.stored?.bytes).toEqual(bytes);
	});

	it("refused, by a plugin that limits the transforms", async () => {
		const authorizeImageTransform = vi.fn(async () => false);
		const hooks: Partial<PluginHooks> = { authorizeImageTransform: [authorizeImageTransform], onMediaEvent: [] };
		const { answer, key } = await upload({
			optimize: WEBP,
			worker: { [PLUGIN_HOOKS_VARIABLE]: { ...hooks, beforeLinkRedeem: [] } } as never,
		});
		expect(answer).toMatchObject({ optimized: false, reason: "refused" });
		const params = { width: 48, fit: "scale-down", format: "webp" };
		expect(authorizeImageTransform).toHaveBeenCalledWith(expect.anything(), { key, params, isUpload: true });
	});
});

describe("which uploads are optimized", () => {
	const uploadRules = { image: { optimize: WEBP } };

	it("the images of a Worker whose rule says so", async () => {
		expect((await upload({ worker: { uploadRules } })).answer).toMatchObject({ optimized: true });
	});

	it("not the one that asks for the original, nor anything when nobody asks", async () => {
		const asked = await upload({ optimize: false, worker: { uploadRules } });
		expect(asked.answer).not.toHaveProperty("optimized");
		expect(asked.stored?.bytes).toEqual(photo);
		expect((await upload()).answer).not.toHaveProperty("optimized");
	});

	it("never an asset, whose uploader checks its bytes", async () => {
		const { answer } = await upload({
			optimize: WEBP,
			worker: { uploadRules },
			request: { path: "brand/logo.jpg", filename: undefined },
		});
		expect(answer).not.toHaveProperty("optimized");
	});

	it.each([
		["another format", { format: "jpeg" }],
		["no format", { maxWidth: 100 }],
		["a side of 0", { format: "webp", maxWidth: 0 }],
		["a side over 4096", { format: "webp", maxHeight: 5000 }],
		["a quality over 100", { format: "webp", quality: 101 }],
		["a string", "webp"],
		["null", null],
	])("is refused with %s", async (_name, optimize) => {
		const { created } = await upload({ optimize });
		expect(created.status).toBe(400);
		expect(await created.json()).toMatchObject({ code: "invalid_optimize" });
	});
});
