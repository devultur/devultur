// @vitest-environment jsdom
import type Hls from "hls.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachPlaybackMetrics } from "./metrics";

const SRC = "https://cdn.example.com/v1/media/public/video/v1/hls/playlist.m3u8";
const Events = { LEVEL_SWITCHED: "hlsLevelSwitched", ERROR: "hlsError" } as const;

// The bits of hls.js the metrics read: its events, its levels, and its constructor's `Events`.
class FakeHls {
	static Events = Events;
	levels = [{ bitrate: 800_000 }, { bitrate: 2_500_000 }];
	private handlers = new Map<string, (event: string, data: unknown) => void>();
	on(event: string, handler: (event: string, data: unknown) => void) {
		this.handlers.set(event, handler);
	}
	off(event: string) {
		this.handlers.delete(event);
	}
	emit(event: string, data: unknown) {
		this.handlers.get(event)?.(event, data);
	}
}

function stubBeacons() {
	const beacons: Array<Record<string, unknown>> = [];
	Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: () => false });
	vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
		beacons.push(JSON.parse(String(init?.body)));
		return new Response(null, { status: 204 });
	});
	return beacons;
}

afterEach(() => vi.unstubAllGlobals());

describe("attachPlaybackMetrics", () => {
	it.each(["startup", "rebuffer"])("excludes time in the back-forward cache during %s", (phase) => {
		vi.useFakeTimers({ now: 0 });
		try {
			const beacons = stubBeacons();
			const video = document.createElement("video");
			const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
			Object.defineProperty(video, "paused", { value: false });
			Object.defineProperty(video, "readyState", { value: 2 });
			video.dispatchEvent(new Event("play"));
			if (phase === "rebuffer") video.dispatchEvent(new Event("playing"));
			video.dispatchEvent(new Event("waiting"));
			vi.advanceTimersByTime(100);
			window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
			vi.advanceTimersByTime(60_000);
			window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
			vi.advanceTimersByTime(200);
			video.dispatchEvent(new Event("playing"));
			metrics?.detach();
			const total = (key: string) => beacons.reduce((elapsed, beacon) => elapsed + Number(beacon[key]), 0);
			expect(total("watchMs")).toBe(0);
			expect(total("rebufferCount")).toBe(phase === "startup" ? 0 : 1);
			expect(total(phase === "startup" ? "startupMs" : "rebufferMs")).toBe(300);
		} finally {
			vi.useRealTimers();
		}
	});

	it.each(["pagehide", "timer", "detach"])("never counts time after losing a frame (%s)", (exit) => {
		vi.useFakeTimers({ now: 0 });
		const frame = document.createElement("iframe");
		document.body.append(frame);
		try {
			const beacons = stubBeacons();
			const page = frame.contentDocument as Document;
			const video = page.createElement("video");
			const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
			video.dispatchEvent(new Event("playing"));
			vi.advanceTimersByTime(1000);
			if (exit === "pagehide") {
				frame.contentWindow?.dispatchEvent(new PageTransitionEvent("pagehide"));
				expect(vi.getTimerCount()).toBe(0);
				const hls = new FakeHls();
				const follow = vi.spyOn(hls, "on");
				metrics?.setHls(hls as unknown as Hls);
				expect(follow).not.toHaveBeenCalled();
			} else {
				Object.defineProperty(page, "visibilityState", { value: "hidden" });
				page.dispatchEvent(new Event("visibilitychange"));
			}
			Object.defineProperty(page, "defaultView", { value: null });
			frame.remove();
			vi.advanceTimersByTime(exit === "detach" ? 5000 : 59_000);
			metrics?.detach();
			expect(beacons.map(({ watchMs }) => watchMs)).toEqual([1000]);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			frame.remove();
			vi.useRealTimers();
		}
	});

	it.each([true, false])("resumes the same view after caching (already playing: %s)", (isPlaying) => {
		vi.useFakeTimers({ now: 0 });
		try {
			const beacons = stubBeacons();
			const video = document.createElement("video");
			const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
			video.dispatchEvent(new Event("playing"));
			vi.advanceTimersByTime(1000);
			window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
			vi.advanceTimersByTime(60_000);
			Object.defineProperty(video, "paused", { value: !isPlaying });
			Object.defineProperty(video, "readyState", { value: 3 });
			window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
			if (!isPlaying) {
				vi.advanceTimersByTime(500);
				video.dispatchEvent(new Event("playing"));
			}
			vi.advanceTimersByTime(2000);
			metrics?.detach();
			expect(beacons.map(({ watchMs, viewStart }) => [watchMs, viewStart])).toEqual([
				[1000, 1],
				[2000, 0],
			]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("counts hls.js's rendition switches and errors once it plays the source, and not the element's", () => {
		const beacons = stubBeacons();
		const video = document.createElement("video");
		const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
		const hls = new FakeHls();
		video.dispatchEvent(new Event("play"));

		metrics?.setHls(hls as unknown as Hls);
		// The first rendition is a selection; the second, a switch.
		hls.emit(Events.LEVEL_SWITCHED, { level: 0 });
		hls.emit(Events.LEVEL_SWITCHED, { level: 1 });
		hls.emit(Events.ERROR, { type: "networkError", details: "fragLoadError", fatal: false });
		video.dispatchEvent(new Event("error"));
		metrics?.detach();

		expect(beacons).toEqual([
			expect.objectContaining({
				engine: "hls.js",
				renditionSwitches: 1,
				nonFatalErrors: 1,
				fatalErrors: 0,
				errorCode: "networkError:fragLoadError",
			}),
		]);
	});

	it("stops counting watch time when another file of the same view replaces the one playing", () => {
		vi.useFakeTimers({ now: 0 });
		try {
			const beacons = stubBeacons();
			const video = document.createElement("video");
			const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
			video.dispatchEvent(new Event("play"));
			video.dispatchEvent(new Event("playing"));
			vi.setSystemTime(1000);
			// Loading the next file stops the element without a pause.
			video.dispatchEvent(new Event("emptied"));
			vi.setSystemTime(61_000);
			metrics?.detach();

			expect(beacons).toEqual([expect.objectContaining({ watchMs: 1000 })]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("counts stalls again after a file swap that cut a seek short", () => {
		const beacons = stubBeacons();
		const video = document.createElement("video");
		const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
		for (const type of ["play", "playing", "seeking", "emptied", "playing", "waiting"]) {
			video.dispatchEvent(new Event(type));
		}
		metrics?.detach();

		expect(beacons).toEqual([expect.objectContaining({ rebufferCount: 1 })]);
	});

	it("stops following hls.js when it goes, and counts the element's errors again", () => {
		const beacons = stubBeacons();
		const video = document.createElement("video");
		const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
		const hls = new FakeHls();
		video.dispatchEvent(new Event("play"));

		metrics?.setHls(hls as unknown as Hls);
		metrics?.setHls(null);
		hls.emit(Events.LEVEL_SWITCHED, { level: 0 });
		hls.emit(Events.LEVEL_SWITCHED, { level: 1 });
		video.dispatchEvent(new Event("error"));
		metrics?.detach();

		expect(beacons).toEqual([
			expect.objectContaining({ engine: "native", renditionSwitches: 0, fatalErrors: 1, errorCode: "MEDIA_ERR_0" }),
		]);
	});

	it("sends a view's last beacon once, however many times it's stopped", () => {
		const beacons = stubBeacons();
		const video = document.createElement("video");
		const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
		video.dispatchEvent(new Event("play"));

		metrics?.detach();
		video.dispatchEvent(new Event("play"));
		metrics?.detach();

		expect(beacons).toHaveLength(1);
	});

	it("sends a view as the video's own page goes: a frame's, not the page around it", () => {
		const beacons = stubBeacons();
		const frame = document.createElement("iframe");
		document.body.append(frame);
		const frameDocument = frame.contentDocument as Document;
		const frameWindow = frame.contentWindow as Window;
		const hide = (page: Document) => {
			Object.defineProperty(page, "visibilityState", { configurable: true, value: "hidden" });
			page.dispatchEvent(new Event("visibilitychange"));
			Reflect.deleteProperty(page, "visibilityState");
		};
		const leaving: Array<[string, () => void, number]> = [
			["the page around it hides", () => hide(document), 0],
			["the page around it goes", () => window.dispatchEvent(new Event("pagehide")), 0],
			["its own hides", () => hide(frameDocument), 1],
			["its own goes", () => frameWindow.dispatchEvent(new Event("pagehide")), 1],
		];
		for (const [name, leave, sent] of leaving) {
			beacons.length = 0;
			const video = frameDocument.createElement("video");
			const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
			video.dispatchEvent(new Event("play"));
			leave();
			expect(beacons, name).toHaveLength(sent);
			metrics?.detach();

			// Let go of: nothing more to send.
			beacons.length = 0;
			video.dispatchEvent(new Event("play"));
			leave();
			expect(beacons, name).toHaveLength(0);
		}
		frame.remove();
	});

	it("stops its timer once the video's frame leaves the page, the player still attached", () => {
		vi.useFakeTimers();
		try {
			stubBeacons();
			const frame = document.createElement("iframe");
			document.body.append(frame);
			const video = (frame.contentDocument as Document).createElement("video");
			attachPlaybackMetrics(video, { src: SRC, token: () => undefined });
			vi.advanceTimersByTime(60_000);
			expect(vi.getTimerCount()).toBe(1);

			// Browsers take the window from a removed frame's document; jsdom leaves it.
			Object.defineProperty(frame.contentDocument as Document, "defaultView", { value: null });
			frame.remove();
			vi.advanceTimersByTime(30_000);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("carries a viewer token (a JWT) in the beacon, read when it leaves, and no other kind of token", () => {
		const beacons = stubBeacons();
		const sendView = (tokens: { atStart: string; atEnd: string }) => {
			let token = tokens.atStart;
			const video = document.createElement("video");
			const metrics = attachPlaybackMetrics(video, { src: SRC, token: () => token });
			video.dispatchEvent(new Event("play"));
			token = tokens.atEnd;
			metrics?.detach();
		};

		sendView({ atStart: "header.payload.signature", atEnd: "refreshed.payload.signature" });
		sendView({ atStart: "opaque-api-key", atEnd: "opaque-api-key" });

		expect(beacons.map((beacon) => beacon.token)).toEqual(["refreshed.payload.signature", undefined]);
	});
});
