// @vitest-environment jsdom
// Loading a source: hls.js for a playlist (mocked here; jsdom has no Media Source Extensions), the element otherwise.
import Hls from "hls.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachSource, type MediaAccess, type MediaSourceOptions } from "./media-source";

type Handler = (event: string, data: unknown) => void;
type FakeEngine = {
	config: { xhrSetup: (xhr: XMLHttpRequest, url: string) => void };
	levels: Array<{ height: number; width: number; bitrate: number }>;
	currentLevel: number;
	manualLevel: number;
	autoLevelEnabled: boolean;
	isDestroyed: boolean;
	emit: (event: string, data?: unknown) => void;
};

const { engines } = vi.hoisted(() => ({ engines: [] as FakeEngine[] }));

vi.mock("hls.js", () => {
	class FakeHls {
		static Events = { MANIFEST_PARSED: "hlsManifestParsed", LEVEL_SWITCHED: "hlsLevelSwitched", ERROR: "hlsError" };
		static isSupported = () => true;
		levels = [
			{ height: 360, width: 640, bitrate: 800_000 },
			{ height: 720, width: 1280, bitrate: 2_500_000 },
		];
		currentLevel = 0;
		manualLevel = -1;
		autoLevelEnabled = true;
		isDestroyed = false;
		private handlers = new Map<string, Set<Handler>>();
		constructor(public config: FakeEngine["config"]) {
			engines.push(this);
		}
		on(event: string, handler: Handler) {
			this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(handler));
		}
		off(event: string, handler: Handler) {
			this.handlers.get(event)?.delete(handler);
		}
		emit(event: string, data: unknown = {}) {
			for (const handler of this.handlers.get(event) ?? []) handler(event, data);
		}
		loadSource() {}
		attachMedia() {}
		destroy() {
			this.isDestroyed = true;
		}
	}
	return { default: FakeHls };
});

const PLAYLIST = "https://cdn.example.com/v1/media/video/v1/hls/playlist.m3u8";

function attach(src: string, access: MediaAccess = {}, overrides: Partial<MediaSourceOptions> = {}) {
	const video = document.createElement("video");
	const calls = { qualities: [] as unknown[], quality: [] as number[] };
	const source = attachSource(video, {
		src,
		access: () => access,
		onQualities: (qualities, current) => calls.qualities.push([qualities.length, current]),
		onQuality: (level) => calls.quality.push(level),
		onError: () => {},
		...overrides,
	});
	return { video, source, calls };
}

// What a request carries, as hls.js would send it: through the config's `xhrSetup`.
function headersFor(engine: FakeEngine, url: string) {
	const headers: Record<string, string> = {};
	const xhr = { open: () => {}, setRequestHeader: (name: string, value: string) => (headers[name] = value) };
	engine.config.xhrSetup(xhr as unknown as XMLHttpRequest, url);
	return headers;
}

const engineReady = () => vi.waitFor(() => expect(engines.length).toBeGreaterThan(0));

beforeEach(() => {
	engines.length = 0;
	// jsdom doesn't implement load().
	HTMLMediaElement.prototype.load = () => {};
});

afterEach(() => vi.restoreAllMocks());

describe("attachSource", () => {
	it("only flushes HLS when the selected level changes, even if the playing level lags behind", async () => {
		const { source } = attach(PLAYLIST);
		await engineReady();
		const engine = engines[0] as FakeEngine;
		const switchLevel = vi.fn((level: number) => {
			engine.manualLevel = level;
		});
		Object.defineProperty(engine, "currentLevel", { get: () => 0, set: switchLevel });
		source.setQuality(-1);
		source.setQuality(0);
		source.setQuality(0);
		source.setQuality(1);
		source.setQuality(1);
		source.setQuality(-1);
		source.setQuality(-1);
		expect(switchLevel.mock.calls).toEqual([[0], [1], [-1]]);
		source.detach();
	});

	it("sends the token and session secret to the playlist's own origin only, as they are at each request", async () => {
		const access: MediaAccess = { token: "viewer-token", sessionSecret: "session-secret" };
		attach(PLAYLIST, access);
		await engineReady();
		const [engine] = engines as [FakeEngine];

		expect(headersFor(engine, "https://cdn.example.com/v1/media/video/v1/hls/720p/seg-1.ts")).toEqual({
			Authorization: "Bearer viewer-token",
			"X-Devultur-Session": "session-secret",
		});
		expect(headersFor(engine, "https://keys.elsewhere.example/key.bin")).toEqual({});

		access.token = "refreshed-token";
		expect(headersFor(engine, PLAYLIST).Authorization).toBe("Bearer refreshed-token");
	});

	it("sends no credentials without a token", async () => {
		attach(PLAYLIST);
		await engineReady();
		expect(headersFor(engines[0] as FakeEngine, PLAYLIST)).toEqual({});
	});

	it("reports -1 while hls.js picks the rendition itself, and the level once one is chosen", async () => {
		const { calls, source } = attach(PLAYLIST);
		await engineReady();
		const engine = engines[0] as FakeEngine;

		engine.emit("hlsManifestParsed");
		engine.emit("hlsLevelSwitched", { level: 1 });
		source.setQuality(1);
		engine.autoLevelEnabled = false;
		engine.emit("hlsLevelSwitched", { level: 1 });

		expect(calls.qualities).toEqual([[2, -1]]);
		expect(calls.quality).toEqual([-1, 1]);
		expect(engine.currentLevel).toBe(1);
	});

	it("never starts hls.js for a source detached while hls.js was still loading", async () => {
		const { source } = attach(PLAYLIST);
		source.detach();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(engines).toEqual([]);
	});

	it("destroys hls.js when detached", async () => {
		const onEngine = vi.fn();
		const { source } = attach(PLAYLIST, {}, { onEngine });
		await engineReady();
		source.detach();
		expect(engines[0]?.isDestroyed).toBe(true);
		expect(onEngine.mock.calls.map(([engine]) => engine === null)).toEqual([false, true]);
	});

	it("destroys an engine that fails to start, and lets the browser play the playlist itself", async () => {
		vi.spyOn(Hls.prototype, "attachMedia").mockImplementation(() => {
			throw new Error("No Media Source Extensions");
		});
		const { video } = attach(PLAYLIST);
		await vi.waitFor(() => expect(video.getAttribute("src")).toBe(PLAYLIST));
		expect(engines[0]?.isDestroyed).toBe(true);
	});

	it("plays a file in the element, and lets go of it when detached", () => {
		const { video, source } = attach("https://cdn.example.com/v1/media/clip.mp4");
		expect(video.getAttribute("src")).toBe("https://cdn.example.com/v1/media/clip.mp4");
		source.detach();
		expect(video.hasAttribute("src")).toBe(false);
	});
});
