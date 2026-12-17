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
