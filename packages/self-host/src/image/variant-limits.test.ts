// What stops someone who can reach an image from generating variants without end: a limit per original, and a plugin.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createWorker, defaultPlugins, type WorkerPlugin } from "../index";
import { WORKER_SECRETS } from "../plugins/worker-secret-auth-test-env";
import { updateRequestState } from "../request-state";
import { type MemoryBucket, mediaApp, memoryBucket, sampleJpeg, viewerToken } from "./test-support";
import { DEFAULT_MAX_STORED_VARIANTS } from "./transform-plan";

vi.mock("./wasm-modules", async () => (await import("./test-support")).diskWasmModules());

const PHOTO = "public/image/a/photo.jpg";
const GIF = "public/image/a/anim.gif";
const ANIMATED = "public/image/a/anim.webp";
/** The header of a 1×1 WebP with the animation flag. */
const animatedWebp = Uint8Array.from("RIFF\0\0\0\0WEBPVP8X\n\0\0\0\x02".padEnd(30, "\0"), (char) => char.charCodeAt(0));

let jpeg: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
	jpeg = await sampleJpeg(96, 64);
});
afterEach(() => vi.restoreAllMocks());

async function bucketWith(variants = 0, key = PHOTO): Promise<MemoryBucket> {
	const bucket = memoryBucket();
	await bucket.put(key, jpeg, { httpMetadata: { contentType: "image/jpeg" } });
	for (let index = 0; index < variants; index++) await bucket.put(`${key}/__variants/w${index + 1000}`, jpeg);
	return bucket;
}

function stubCloudflare() {
	vi.spyOn(console, "log").mockImplementation(() => {});
	return vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("cf"));
}

describe("the limit of variants per original", () => {
	it("serves the original for a new variant past it, and still the ones already stored", async () => {
		const bucket = await bucketWith();
		const cloudflare = stubCloudflare();
		const request = mediaApp({ MEDIA_BUCKET: bucket, IMAGE_TRANSFORMS_MAX_VARIANTS: "2" });
		for (const width of [10, 20]) expect((await request(`/v1/media/${PHOTO}?w=${width}`)).status).toBe(200);
		const stored = bucket.objects.size;

		const refused = await request(`/v1/media/${PHOTO}?w=30&h=5&fit=cover&format=webp&q=80`);
		expect(refused.status).toBe(302);
		expect(refused.headers.get("Location")).toBe(`/v1/media/${PHOTO}`);
		expect(refused.headers.get("Cache-Control")).toBe("no-store");
		expect(bucket.objects.size).toBe(stored);
		expect(cloudflare).not.toHaveBeenCalled();
		expect((await request(`/v1/media/${PHOTO}?w=10`)).status).toBe(200);

		// The long names go too: any of them left would ask for the variant again.
		const longNames = await request(`/v1/media/${PHOTO}?width=30&height=5&quality=80`);
		expect(longNames.headers.get("Location")).toBe(`/v1/media/${PHOTO}`);
	});

	it("holds when the requests arrive together", async () => {
		const bucket = await bucketWith();
		stubCloudflare();
		const request = mediaApp({ MEDIA_BUCKET: bucket, IMAGE_TRANSFORMS_MAX_VARIANTS: "2" });
		const widths = [10, 11, 12, 13, 14, 15];
		const responses = await Promise.all(widths.map((width) => request(`/v1/media/${PHOTO}?w=${width}`)));
		expect(responses.map(({ status }) => status).sort()).toEqual([200, 200, 302, 302, 302, 302]);
		expect(bucket.objects.size).toBe(1 + 2);
	});

	it("doesn't make the other images wait for a visitor who left while it was counting", async () => {
		const other = "public/image/b/other.jpg";
		const bucket = await bucketWith();
		await bucket.put(other, jpeg, { httpMetadata: { contentType: "image/jpeg" } });
		// What a request waits for when its visitor leaves never settles.
		const list = vi.spyOn(bucket, "list").mockImplementationOnce(() => new Promise(() => {}));
		const request = mediaApp({ MEDIA_BUCKET: bucket });
		void request(`/v1/media/${PHOTO}?w=10`);
		await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
		expect((await request(`/v1/media/${other}?w=10`)).status).toBe(200);
	});

	it("applies to a large original, whose master counts as one", async () => {
		const bucket = await bucketWith(1);
		vi.spyOn(console, "log").mockImplementation(() => {});
		const master = await sampleJpeg(72, 48);
		const headers = { "content-type": "image/jpeg", "content-length": String(master.byteLength) };
		vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(master.slice(), { headers }));
		// 96×64 is over 0.004 megapixels: the variants come from the master.
		const env = { MEDIA_BUCKET: bucket, IMAGE_TRANSFORMS_MAX_MEGAPIXELS: "0.004", IMAGE_TRANSFORMS_MAX_VARIANTS: "2" };
		expect((await mediaApp(env)(`/v1/media/${PHOTO}?w=40`)).status).toBe(302);
		expect(bucket.objects.has(`${PHOTO}/__variants/mezzanine.jpeg`)).toBe(true);
		expect(bucket.objects.size).toBe(3);
	});

	it.each([
		["a size too large for the Worker", PHOTO, "?w=2000&fit=contain"],
		["an animated image", ANIMATED, "?w=10"],
	])("neither counts nor refuses what is never stored: %s", async (_name, key, query) => {
		const bucket = await bucketWith(1, key);
		if (key === ANIMATED) await bucket.put(key, animatedWebp, { httpMetadata: { contentType: "image/webp" } });
		const list = vi.spyOn(bucket, "list");
		stubCloudflare();
		const request = mediaApp({ MEDIA_BUCKET: bucket, IMAGE_TRANSFORMS_MAX_VARIANTS: "1" });
		expect(await (await request(`/v1/media/${key}${query}`)).text()).toBe("cf");
		expect(list).not.toHaveBeenCalled();
	});

	it.each([
		["default", undefined, DEFAULT_MAX_STORED_VARIANTS],
		["a limit over a page of the listing", "1200", 1200],
	])("counts what is stored: %s", async (_name, configured, max) => {
		const env = { IMAGE_TRANSFORMS_MAX_VARIANTS: configured };
		const below = mediaApp({ ...env, MEDIA_BUCKET: await bucketWith(max - 1) });
		expect((await below(`/v1/media/${PHOTO}?w=10`)).status).toBe(200);
		const full = mediaApp({ ...env, MEDIA_BUCKET: await bucketWith(max) });
		expect((await full(`/v1/media/${PHOTO}?w=10`)).status).toBe(302);
	});

	it("keeps the viewer's token and the download on the way to the original", async () => {
		const key = "private/image/a/photo.jpg";
		const request = mediaApp({ MEDIA_BUCKET: await bucketWith(1, key), IMAGE_TRANSFORMS_MAX_VARIANTS: "1" });
		const token = await viewerToken();
		const refused = await request(`/v1/media/${key}?w=10&token=${token}&download=a.jpg`);
		expect(refused.headers.get("Location")).toBe(`/v1/media/${key}?token=${token}&download=a.jpg`);
		expect((await request(refused.headers.get("Location") ?? "")).status).toBe(200);
	});
});

describe("a plugin that authorizes transforms", () => {
	it("is asked before a variant is generated, not to serve it again", async () => {
		const authorize = vi.fn(async () => true);
		const bucket = await bucketWith();
		const request = mediaApp({ MEDIA_BUCKET: bucket }, { authorizeImageTransform: [authorize] });
		for (let time = 0; time < 2; time++) await request(`/v1/media/${PHOTO}?w=10&format=webp`);
		await request(`/v1/media/${PHOTO}`);
		expect(authorize.mock.calls).toEqual([[expect.anything(), { key: PHOTO, params: { width: 10, format: "webp" } }]]);
	});

	it.each([
		["the Worker", PHOTO, "image/jpeg", {}],
		["Cloudflare Images, for a GIF", GIF, "image/gif", {}],
		["Cloudflare Images, always", PHOTO, "image/jpeg", { IMAGE_TRANSFORMS: "cloudflare" }],
	])("refuses what would be generated by %s", async (_name, key, contentType, env) => {
		const bucket = memoryBucket();
		await bucket.put(key, jpeg, { httpMetadata: { contentType } });
		const cloudflare = stubCloudflare();
		const allow = vi.fn(() => true);
		const refuse = vi.fn(() => false);
		const never = vi.fn(() => true);
		const hooks = { authorizeImageTransform: [allow, refuse, never] };
		const refused = await mediaApp({ MEDIA_BUCKET: bucket, ...env }, hooks)(`/v1/media/${key}?w=10`);
		expect(refused.status).toBe(302);
		expect(refused.headers.get("Location")).toBe(`/v1/media/${key}`);
		expect([allow, refuse, never].map((hook) => hook.mock.calls.length)).toEqual([1, 1, 0]);
		expect(bucket.objects.size).toBe(1);
		expect(cloudflare).not.toHaveBeenCalled();
	});

	it("refuses when it fails, so the image still loads", async () => {
		const failure = vi.spyOn(console, "error").mockImplementation(() => {});
		stubCloudflare();
		const broken = () => {
			throw new Error("binding not configured");
		};
		const request = mediaApp({ MEDIA_BUCKET: await bucketWith() }, { authorizeImageTransform: [broken] });
		expect((await request(`/v1/media/${PHOTO}?w=10`)).status).toBe(302);
		expect((await request(`/v1/media/${PHOTO}`)).status).toBe(200);
		expect(failure).toHaveBeenCalledOnce();
	});

	it("is registered with `createWorker` and gets the key without the storage prefix", async () => {
		stubCloudflare();
		const bucket = await bucketWith(0, `tenant/${PHOTO}`);
		const authorize = vi.fn(() => false);
		const plugin: WorkerPlugin = {
			name: "sizes",
			middleware: {
				afterAuth: [
					async (context, next) => {
						updateRequestState(context, { storagePrefix: "tenant/" });
						await next();
					},
				],
			},
			authorizeImageTransform: authorize,
		};
		const response = await createWorker({ plugins: [...defaultPlugins(), plugin] }).request(
			`https://media.test/v1/media/${PHOTO}?w=10`,
			{},
			{ MEDIA_BUCKET: bucket, DELIVERY_SIGN_SECRET: "secret", ...WORKER_SECRETS } as never,
			{ waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext,
		);
		expect(response.status).toBe(302);
		expect(authorize.mock.calls).toEqual([[expect.anything(), { key: PHOTO, params: { width: 10 } }]]);
	});

	it("is asked once when the Worker leaves the variant to Cloudflare Images", async () => {
		const bucket = memoryBucket();
		await bucket.put(GIF, jpeg, { httpMetadata: { contentType: "image/gif" } });
		const cloudflare = stubCloudflare();
		const authorize = vi.fn(() => true);
		const response = await mediaApp(
			{ MEDIA_BUCKET: bucket },
			{ authorizeImageTransform: [authorize] },
		)(`/v1/media/${GIF}?w=10`);
		expect(await response.text()).toBe("cf");
		expect(cloudflare).toHaveBeenCalledOnce();
		expect(authorize).toHaveBeenCalledOnce();
	});
});
