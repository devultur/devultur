import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createProbe } from "node:net";
import { release, tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { chromium, firefox, webkit } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import type { Fixture } from "./fixtures";
import { type Mutation, mutationPlugin } from "./mutation";
import { directory, type Engine, root } from "./workspace";

export const port = Number(process.env.MEDIA_PORT ?? 5217);
export const origin = `http://127.0.0.1:${port}`;
export const playbackGap = "WebKit could not play the local VP8 clip on WSL. Check GStreamer WebM and VP8 support.";
const isWSL = /microsoft|wsl/i.test(release());
const plugins = join(root, ".scratch/verification/gstreamer");
let playbackProbe: Promise<boolean> | undefined;
export function startBrowser(engine: Engine) {
	if (engine === "webkit" && isWSL && existsSync(plugins)) {
		const path = [plugins, process.env.GST_PLUGIN_PATH_1_0 ?? process.env.GST_PLUGIN_PATH].filter(Boolean).join(":");
		return webkit.launch({ headless: true, env: { ...process.env, GST_PLUGIN_PATH_1_0: path } });
	}
	return { chromium, firefox, webkit }[engine].launch({ headless: true });
}

// A missing decoder can terminate a WebKit page on WSL. Probe in a separate process before the real checks.
async function canPlayClip() {
	const browser = await startBrowser("webkit");
	try {
		const page = await browser.newPage();
		page.setDefaultTimeout(6000);
		const clip = readFileSync(join(directory, "app/public/wide.webm"));
		await page.route(`${origin}/**`, (route) =>
			route.request().url().endsWith(".webm")
				? route.fulfill({ body: clip, contentType: "video/webm" })
				: route.fulfill({
						body: '<video autoplay muted playsinline src="/wide.webm"></video>',
						contentType: "text/html",
					}),
		);
		await page.goto(origin, { waitUntil: "domcontentloaded" });
		await page.waitForFunction(() => {
			const video = document.querySelector("video")!;
			return video.videoWidth > 0 && video.currentTime > 0.3;
		});
		return true;
	} catch {
		return false;
	} finally {
		await browser.close().catch(() => {});
	}
}
export async function isSourceFree(engine: Engine) {
	if (engine !== "webkit" || !isWSL) return false;
	playbackProbe ??= canPlayClip().catch(() => false);
	return !(await playbackProbe);
}
export async function freePort() {
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid MEDIA_PORT");
	return new Promise<boolean>((resolve) => {
		const probe = createProbe();
		probe.on("error", () => resolve(false));
		probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
	});
}
export async function closeServer(server: ViteDevServer) {
	try {
		await server.close();
	} finally {
		// Vite's resolver can retain closed environments across mutation runs.
		for (const environment of Object.values(server.environments)) environment.moduleGraph.invalidateAll();
	}
}

export async function serve(mutation?: Mutation) {
	if (!(await freePort())) throw Error(`Port ${port} is already in use`);
	const cacheDir = mkdtempSync(join(tmpdir(), "media-cache-"));
	const { plugin, isApplied } = mutationPlugin(mutation);
	const source = (file: string) => join(root, "packages", file);
	const server = await createServer({
		configFile: false,
		envFile: false,
		root: join(directory, "app"),
		cacheDir,
		logLevel: "silent",
		plugins: [
			plugin,
			{
				name: "synthetic-media",
				enforce: "pre",
				resolveId(id, importer) {
					if (id === "./use-media-upload" && importer === source("convex/src/crop-upload.tsx"))
						return source("verification/app/crop-upload-hook.ts");
				},
				configureServer(server) {
					server.middlewares.use((request, response, next) => {
						if (request.method === "PUT" && request.url?.startsWith("/test-upload/")) {
							const hash = createHash("sha256");
							request.on("data", (chunk) => hash.update(chunk));
							request.on("end", () => response.writeHead(204, { "X-Upload-Digest": hash.digest("hex") }).end());
							return;
						}
						if (request.url === "/v1/media/wide.webm") request.url = "/wide.webm";
						next();
					});
				},
			},
		],
		server: { host: "127.0.0.1", port, strictPort: true, hmr: false, watch: null, fs: { allow: [root] } },
		resolve: {
			dedupe: ["react", "react-dom", "@ui-sdk/core"],
			alias: [
				{ find: /^@devultur\/react\/video-player$/, replacement: source("react/src/parts/video-player.tsx") },
				{ find: /^@devultur\/react\/transcript$/, replacement: source("react/src/parts/transcript.tsx") },
				{ find: /^@devultur\/react\/image-cropper$/, replacement: source("react/src/parts/image-cropper.tsx") },
				{ find: /^@devultur\/react$/, replacement: source("react/src/index.ts") },
				{ find: /^@devultur\/react\/agent$/, replacement: source("react/src/agent.ts") },
				{ find: /^@devultur\/primitives\/styles.css$/, replacement: source("primitives/src/styles.css") },
				{ find: /^@devultur\/primitives$/, replacement: source("primitives/src/index.ts") },
				{ find: /^@devultur\/core$/, replacement: source("core/src/index.ts") },
				{ find: /^hls\.js$/, replacement: join(directory, "app/hls.ts") },
			],
		},
		optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"] },
		oxc: { jsx: { runtime: "automatic" } },
	});
	async function close() {
		try {
			await closeServer(server);
		} finally {
			rmSync(cacheDir, { force: true, recursive: true });
		}
	}
	try {
		await server.listen();
		return { close, isApplied };
	} catch (error) {
		await close();
		throw error;
	}
}
export const slot = (name: string) => `[data-slot="video-player${name ? `-${name}` : ""}"]`;
export const settle = (page: Page) =>
	page.evaluate(
		() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
	);
export function fixtureScope(page: Page, fixture: Fixture) {
	return fixture.startsWith("frame") ? page.frameLocator("iframe") : page;
}
export async function openFixture(page: Page, fixture: Fixture, width: number, hasMedia: boolean) {
	await page.setViewportSize({ width: width + 48, height: 900 });
	await page.goto(`${origin}/?fixture=${fixture}${hasMedia ? "&media" : ""}`);
	if (
		fixture === "cropAncestorUnmountedHandle" ||
		fixture === "cropRenderUnmountedHandle" ||
		fixture === "cropViewportUnmountedHandle" ||
		fixture === "cropCaptureCloseWithBubble" ||
		fixture === "cropStoppedRelease" ||
		fixture === "cropOpenRelease" ||
		fixture === "cropStoppedOpen" ||
		fixture === "cropCaptureRelease" ||
		fixture === "cropUnmountedHandle" ||
		fixture === "cropPhotoOnRelease" ||
		fixture === "cropReplacedPhoto" ||
		fixture === "cropReplacedRoot"
	) {
		await page.getByRole("slider", { name: "Top edge" }).waitFor();
		await page.waitForFunction(() => document.querySelector("img")?.naturalWidth === 1000);
		await settle(page);
		return;
	}
	if (fixture === "cropDelayedRoot") {
		await page.getByRole("button", { name: "Mount editor" }).waitFor();
		return;
	}
	if (fixture === "cropUpload") {
		await page.getByRole("button", { name: "Pick photo" }).waitFor();
		return;
	}
	if (fixture === "cropCustomHandles") {
		await page.waitForFunction(() => window.cropper?.getCrop()?.width === 1280);
		await settle(page);
		return;
	}
	if (fixture === "cropCancelled") {
		await page.waitForFunction(() => window.cropEvents?.length >= 1);
		await settle(page);
		return;
	}
	if (fixture.startsWith("crop")) {
		await page.locator('[data-slot="image-cropper-confirm"]:enabled').waitFor();
		await settle(page);
		return;
	}
	if (fixture === "stepBatch") {
		await page.locator("[data-batch]").last().waitFor({ state: "attached" });
		await page
			.locator("img")
			.evaluateAll((images) => Promise.all(images.map((img) => (img as HTMLImageElement).decode())));
		await settle(page);
		return;
	}
	if (fixture === "stepBox" || fixture === "stepFrame") {
		await page.getByRole("button", { name: "Encode", disabled: false }).waitFor();
		return;
	}
	if (fixture === "uploads") {
		await page.locator('[data-slot="upload-zone"]').waitFor();
		return;
	}
	if (fixture === "transcript" || fixture === "frameTranscript" || fixture === "readingPanel") {
		await fixtureScope(page, fixture).locator("[data-slot=transcript-cue][data-active]").waitFor();
		await settle(page);
		return;
	}
	const target = fixtureScope(page, fixture);
	await target.locator(slot("")).first().waitFor({ state: "attached" });
	if (hasMedia && fixture !== "agent" && fixture !== "frameClock" && !fixture.startsWith("sound"))
		await page.waitForFunction(() => (window.player.getState()?.duration ?? 0) > 0);
	await settle(page);
}
