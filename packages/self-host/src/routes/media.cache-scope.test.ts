// The edge cache and Cloudflare Images keep what they have by URL. When the credential says whose file it is, the same URL is
// another file for another tenant: `cacheScope` keeps them apart.
import { afterEach, describe, expect, it, vi } from "vitest";
import { signViewerToken } from "../helpers";
import { lockedFixture } from "../object-lock/worker-fixture";
import type { WorkerPlugin } from "../plugin";
import { updateRequestState } from "../request-state";

const HOST = "https://media.example";
const NOTE = "public/asset/note.txt";
const GIF = "private/asset/logo.gif";
const PLAYLIST = "public/video/v1/hls/playlist.m3u8";
const STORYBOARD = "public/video/v1/storyboard/storyboard.vtt";
const PHOTO = "public/asset/photo.png";
const TENANTS = ["ana", "leo"];

/** The header of a PNG of 6 MP: over the limit of the Worker, so Cloudflare makes the master that its sizes come from. */
const LARGE_PNG = Uint8Array.from([
	137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 11, 184, 0, 0, 7, 208,
]);

/** The tenant that the request says it is, like one resolved from an API key. */
const tenantOfRequest: WorkerPlugin = {
	name: "tenant",
	middleware: {
		afterAuth: [
			async (context, next) => {
				const tenant = context.req.header("X-Tenant");
				if (tenant) updateRequestState(context, { storagePrefix: `${tenant}/`, cacheScope: tenant });
				await next();
			},
		],
	},
};

function twoTenants() {
	const copies = new Map<string, Response>();
	const urlOf = (request: Request | string) => (typeof request === "string" ? request : request.url);
	const match = vi.fn(async (request: Request) => copies.get(urlOf(request))?.clone());
	const put = async (request: Request | string, response: Response) =>
		void copies.set(urlOf(request), new Response(await response.arrayBuffer(), response));
	vi.stubGlobal("caches", { default: { match, put } });
	const fixture = lockedFixture({ plugins: [tenantOfRequest] });
	const store = (key: string, contentType: string, content: string | Uint8Array<ArrayBuffer>) =>
		fixture.mediaBucket.objects.set(key, {
			bytes: typeof content === "string" ? new TextEncoder().encode(content) : content,
			httpMetadata: { contentType, cacheControl: "public, max-age=3600" },
			customMetadata: {},
		});
	for (const tenant of TENANTS) {
		store(`${tenant}/${NOTE}`, "text/plain", tenant);
		store(`${tenant}/${GIF}`, "image/gif", `GIF of ${tenant}`);
		store(`${tenant}/${PHOTO}`, "image/png", LARGE_PNG);
		store(`${tenant}/${PLAYLIST}`, "application/vnd.apple.mpegurl", "#EXTM3U\n720p.m3u8\n");
		store(`${tenant}/${STORYBOARD}`, "text/vtt", "WEBVTT\n\nsprite-0.jpg#xywh=0,0,1,1\n");
	}
	const request = async (path: string, headers: Record<string, string>) => {
		const response = await fixture.app.request(
			`${HOST}${path}`,
			{ headers },
			fixture.env as never,
			fixture.executionCtx as never,
		);
		const text = await response.text();
		await fixture.settle();
		return { status: response.status, text };
	};
	const read = async (key: string, tenant: string, credential = "") =>
		(
			await request(`/v1/media/${key}`, {
				"X-Tenant": tenant,
				...(credential ? { Authorization: `Bearer ${credential}` } : {}),
			})
		).text;
	const forget = (key: string) => void fixture.mediaBucket.objects.delete(key);
	return { fixture, copies, match, request, read, forget };
}

const tokenOf = (tenant: string) =>
	signViewerToken({ sub: "u1", aud: tenant, exp: Math.floor(Date.now() / 1000) + 60 }, "delivery");

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("a public file at the same path in two tenants", () => {
	it("is the one of each, also from the edge's copy", async () => {
		const { read, forget } = twoTenants();
		for (const tenant of TENANTS) expect(await read(NOTE, tenant)).toBe(tenant);
		for (const tenant of TENANTS) forget(`${tenant}/${NOTE}`);
		for (const tenant of TENANTS) expect(await read(NOTE, tenant)).toBe(tenant);
	});

	it("has another copy for each query, like its download", async () => {
		const { copies, read } = twoTenants();
		await read(NOTE, "ana");
		await read(`${NOTE}?download=note.txt`, "ana");
		expect(copies.size).toBe(2);
	});

	it("can't be reached through the copy of another one", async () => {
		const { copies, read, request } = twoTenants();
		await read(NOTE, "ana");
		const [copy] = [...copies.keys()].map((url) => new URL(url).pathname);
		const answer = await request(copy ?? "", { "X-Tenant": "leo" });
		expect([answer.status, answer.text.includes("ana"), copies.size]).toEqual([401, false, 1]);
	});

	it("still asks the edge for the range of the request", async () => {
		const { match, request } = twoTenants();
		await request(`/v1/media/${NOTE}`, { "X-Tenant": "ana", Range: "bytes=0-1" });
		expect(match.mock.calls[0]?.[0].headers.get("Range")).toBe("bytes=0-1");
	});

	it("keeps its own URL without a scope, which is what a purge by URL finds", async () => {
		const { copies, request } = twoTenants();
		await request(`/v1/media/ana/${NOTE}`, {});
		await request(`/v1/media/${NOTE}`, {});
		expect([...copies.keys()].every((url) => url.startsWith(`${HOST}/v1/media/`))).toBe(true);
	});
});

describe("an image that Cloudflare makes from a file at the same path in two tenants", () => {
	it("comes from another URL for each, where Cloudflare finds the original of that tenant", async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		const cloudflare = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("image"));
		const { read, request } = twoTenants();
		const originals: string[] = [];
		for (const tenant of TENANTS) {
			expect(await read(`${GIF}?w=10`, tenant, await tokenOf(tenant))).toBe("image");
			const [url, init] = cloudflare.mock.calls.at(-1) ?? [];
			const { Authorization } = (init as { headers: { Authorization: string } }).headers;
			expect(String(url)).not.toContain("token");
			originals.push(String(url));
			const subrequest = { "X-Tenant": tenant, via: "1.1 image-resizing", Authorization };
			expect((await request(String(url).slice(HOST.length), subrequest)).text).toBe(`GIF of ${tenant}`);
		}
		expect(new Set(originals).size).toBe(2);
	});

	it("is the master of each that is stored, when the image is large", async () => {
		vi.spyOn(console, "log").mockImplementation(() => {});
		const cloudflare = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("image"));
		const { read } = twoTenants();
		for (const tenant of TENANTS) {
			await read(`${PHOTO}?w=10`, tenant);
			// The master, and the size that was asked for: here Cloudflare's answer isn't a master that can be used.
			const asked = cloudflare.mock.calls.splice(0).map(([url]) => String(url));
			expect(asked).toEqual(Array(2).fill(`${HOST}/v1/media/${PHOTO}?scope=${tenant}`));
		}
	});
});

describe.each([
	[PLAYLIST, "720p.m3u8", ""],
	[STORYBOARD, "sprite-0.jpg", "#xywh=0,0,1,1"],
])("the files that %s names", (key, name, fragment) => {
	it("are asked for with the viewer token of the request, also if there's a copy without it", async () => {
		const { read } = twoTenants();
		expect(await read(key, "ana")).toContain(`${name}${fragment}\n`);
		const token = await tokenOf("ana");
		expect(await read(key, "ana", token)).toContain(`${name}?token=${token}${fragment}\n`);
	});

	it("never have in their URL a credential that isn't a viewer token", async () => {
		const { read } = twoTenants();
		const uploadToken = await signViewerToken({ typ: "upload", exp: Math.floor(Date.now() / 1000) + 60 }, "delivery");
		for (const credential of ["sk_live_secret", "a.b.c", uploadToken]) {
			expect(await read(key, "ana", credential)).toContain(`${name}${fragment}\n`);
		}
	});

	it("have none in a Worker without the secret that signs them", async () => {
		const { fixture, read } = twoTenants();
		Object.assign(fixture.env, { DELIVERY_SIGN_SECRET: undefined });
		expect(await read(key, "ana", await tokenOf("ana"))).toContain(`${name}${fragment}\n`);
	});
});
