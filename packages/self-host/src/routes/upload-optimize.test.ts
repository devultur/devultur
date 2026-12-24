// `optimize` on upload, end to end in Node with the same `.wasm` files as the Worker: what's stored is the optimized image,
// and nothing is left of the uploaded one.
import { type ImageOptimization, sha256Hex as sha256Of } from "@devultur/core";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type ExportsWorkerOptions, exportsWorker } from "../exports-test-harness";
import { encodeImage, prepareCodecs } from "../image/codecs";
import { readImageDimensions } from "../image/dimensions";
import { diskWasmModules, sampleJpeg } from "../image/test-support";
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
		const webp = (await upload({ optimize: WEBP })).stored!.bytes as Uint8Array<ArrayBuffer>;
		const images = imagesBinding(webp, "image/webp");
		const { answer, stored } = await upload({
			optimize: { ...WEBP, quality: 70 },
			env: { ...NO_WORKER_MEMORY, ...images },
		});
		expect(images.transform).toHaveBeenCalledWith({ width: 48, fit: "scale-down" });
		expect(images.output).toHaveBeenCalledWith({ format: "image/webp", quality: 70 });
		expect(answer).toMatchObject({ optimized: true, contentType: "image/webp" });
		expect(stored?.bytes).toEqual(webp);
		expect(stored?.customMetadata).toMatchObject({ imageWidth: "48", imageHeight: "32" });
	});

	it("says what Cloudflare Images made, when it can't make the format that was asked for", async () => {
		const webp = (await upload({ optimize: WEBP })).stored!.bytes as Uint8Array<ArrayBuffer>;
		const env = { ...NO_WORKER_MEMORY, ...imagesBinding(webp, "image/webp") };
		const { answer, stored } = await upload({ optimize: { format: "avif", maxWidth: 48 }, env });
		expect(answer).toMatchObject({ optimized: true, contentType: "image/webp" });
		expect(stored?.httpMetadata.contentType).toBe("image/webp");
		expect(stored?.httpMetadata.contentDisposition).toContain("logo.webp");
	});

	it("goes to Cloudflare Images too when the codecs would change its colors, or are off", async () => {
		const webp = (await upload({ optimize: WEBP })).stored!.bytes as Uint8Array<ArrayBuffer>;
		const images = imagesBinding(webp, "image/webp");
		await upload({ optimize: WEBP, bytes: unreadableProfile(photo), env: images });
		await upload({ optimize: WEBP, env: { ...images, IMAGE_TRANSFORMS: "cloudflare" } });
		expect(images.transform).toHaveBeenCalledTimes(2);
	});

	it("is stored even if whoever uploads it leaves meanwhile", async () => {
		const worker = exportsWorker();
		const request = { filename: "logo.jpg", contentType: "image/jpeg", optimize: WEBP };
		const { uploadUrl } = (await (await worker.postJson("/v1/upload", request)).json()) as { uploadUrl: string };
		const kept: Promise<unknown>[] = [];
		const executionCtx = { waitUntil: (work: Promise<unknown>) => void kept.push(work) } as unknown as ExecutionContext;
		const init = { method: "PUT", body: photo, headers: { "Content-Type": "image/jpeg" } };
		void worker.app.request(uploadUrl, init, worker.env, executionCtx);
		await vi.waitFor(() => expect(kept.length).toBeGreaterThan(0));
		await Promise.all(kept);
		expect(worker.mediaBucket.objects.size).toBe(1);
	});
});

const NO_WORKER_MEMORY = { IMAGE_TRANSFORMS_MAX_MEGAPIXELS: "0.001" };

/** A stand-in for the binding that always answers `body`, whatever was asked for. */
function imagesBinding(body: BodyInit, contentType: string) {
	const output = vi.fn(async (_options: unknown) => ({
		response: () => new Response(body),
		contentType: () => contentType,
	}));
	const transform = vi.fn((_options: unknown) => ({ output }));
	return { IMAGES: { input: () => ({ transform }) }, transform, output };
}

/** A black and white checkerboard: a PNG repeats it in a few bytes, and a lossy format can't. */
async function checkerboardPng(width: number, height: number) {
	const { codecWasmModules } = await diskWasmModules();
	await prepareCodecs(codecWasmModules, "image/png", "png");
	const colorAt = (index: number) => (((index % width) + Math.floor(index / width)) % 2) * 255;
	const data = new Uint8ClampedArray(width * height * 4).map((_byte, offset) =>
		offset % 4 === 3 ? 255 : colorAt(Math.floor(offset / 4)),
	);
	const image = { data, width, height, colorSpace: "srgb" } as ImageData;
	return new Uint8Array(await encodeImage(image, { format: "png", quality: 100 }));
}

/** The same JPEG with the EXIF of a phone held upright: its pixels are stored lying down. */
function quarterTurned(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
	const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
	const segment = [...new TextEncoder().encode("Exif\0\0"), ...tiff];
	return new Uint8Array([...jpeg.subarray(0, 2), 0xff, 0xe1, 0, segment.length + 2, ...segment, ...jpeg.subarray(2)]);
}

/** The same JPEG with a color profile too short to tell which one. */
function unreadableProfile(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
	const segment = [...new TextEncoder().encode("ICC_PROFILE\0"), 1, 1, 9, 9];
	return new Uint8Array([...jpeg.subarray(0, 2), 0xff, 0xe2, 0, segment.length + 2, ...segment, ...jpeg.subarray(2)]);
}

describe("an image that can't be optimized is stored as it came", () => {
	const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>') as Uint8Array<ArrayBuffer>;
	const GIF = new TextEncoder().encode("GIF89a\x01\x00\x01\x00\x00\x00\x00") as Uint8Array<ArrayBuffer>;

	it.each<[string, UploadOptions]>([
		["format", { bytes: SVG, contentType: "image/svg+xml" }],
		["format", { bytes: GIF, contentType: "image/gif" }],
		["too_large", { env: NO_WORKER_MEMORY }],
		["worker_off", { env: { IMAGE_TRANSFORMS: "cloudflare" } }],
		["failed", { env: { ...NO_WORKER_MEMORY, ...imagesBinding("a JPEG, whatever was asked", "image/jpeg") } }],
		["failed", { env: { ...NO_WORKER_MEMORY, ...imagesBinding("", "image/webp") } }],
		["failed", { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) }],
	])("%s", async (reason, options) => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { answer, stored } = await upload({ optimize: WEBP, ...options });
		const contentType = options.contentType ?? "image/jpeg";
		expect(answer).toMatchObject({ optimized: false, reason, contentType });
		expect(stored?.httpMetadata.contentType).toBe(contentType);
		expect(stored?.bytes).toEqual(options.bytes ?? photo);
	});

	it("color_profile: its colors would change, and there is no Cloudflare Images", async () => {
		const bytes = unreadableProfile(photo);
		const { answer, stored } = await upload({ optimize: WEBP, bytes });
		expect(answer).toMatchObject({ optimized: false, reason: "color_profile" });
		expect(stored?.bytes).toEqual(bytes);
	});

	it("too_large: an AVIF over a megapixel, whose encoder needs more memory than the Worker has", async () => {
		const bytes = await sampleJpeg(1200, 900);
		const { answer } = await upload({ optimize: { format: "avif" }, bytes });
		expect(answer).toMatchObject({ optimized: false, reason: "too_large" });
	});

	it("too_large: an AVIF of a photo stored lying down, measured as it's shown", async () => {
		const upright = await sampleJpeg(1200, 700);
		const optimize: ImageOptimization = { format: "avif", maxWidth: 960 };
		expect((await upload({ optimize, bytes: upright })).answer).toMatchObject({ optimized: true });
		const { answer } = await upload({ optimize, bytes: quarterTurned(await sampleJpeg(1600, 700)) });
		expect(answer).toMatchObject({ optimized: false, reason: "too_large" });
	});

	it("already_optimal: a PNG that would get bigger", async () => {
		const bytes = await checkerboardPng(64, 64);
		const { answer, stored } = await upload({
			optimize: { format: "webp", quality: 100 },
			bytes,
			contentType: "image/png",
		});
		expect(answer).toMatchObject({ optimized: false, reason: "already_optimal" });
		expect(stored?.bytes).toEqual(bytes);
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

	it("none with a rule that would ruin them: the upload fails, and says why", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const wrong = { image: { optimize: { format: "webp" as const, quality: 0.8 } } };
		const { created } = await upload({ worker: { uploadRules: wrong } });
		expect(created.status).toBe(500);
		expect(JSON.stringify(error.mock.calls.map(String))).toContain("quality");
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
