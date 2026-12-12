// @vitest-environment jsdom
// Storyboard previews on the seek bar, and playback metrics: the rest of what the all-in-one player did.
import { mount, settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMetadata, stubMediaPlayback } from "./jsdom-media";
import { createMetricsControl } from "./metrics";
import { type VideoPlayerOptions, videoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/v1/media/public/video/v1/clip.mp4";
const STORYBOARD = "https://cdn.example.com/v1/media/public/video/v1/storyboard.vtt";
const STORYBOARD_VTT = [
	"WEBVTT",
	"",
	"00:00:00.000 --> 00:00:10.000",
	"sprite-0.jpg#xywh=0,0,160,90",
	"",
	"00:00:10.000 --> 00:02:00.000",
	"sprite-0.jpg#xywh=160,0,160,90",
	"",
].join("\n");
const MARKUP = `<root><video as="video"></video><seek><seek-preview text></seek-preview></seek></root>`;

type Request = { url: string; headers?: HeadersInit; body?: BodyInit | null };

function stubFetch() {
	const requests: Request[] = [];
	vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
		requests.push({ url, headers: init?.headers, body: init?.body });
		if (url.includes(".vtt")) return new Response(STORYBOARD_VTT, { status: 200 });
		return new Response(new Blob(["sprite"]), { status: 200 });
	});
	return requests;
}

function mountPlayer(options: VideoPlayerOptions = {}) {
	const view = mount(videoPlayer, { src: SRC, ...options }, MARKUP);
	const video = view.part("video") as HTMLVideoElement;
	const seek = view.part("seek") as HTMLElement;
	seek.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 20 });
	loadMetadata(video, 120);
	const pointAt = (clientX: number) => seek.dispatchEvent(new MouseEvent("pointermove", { clientX, bubbles: true }));
	return { view, video, seek, pointAt };
}

beforeEach(stubMediaPlayback);

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

describe("storyboard previews", () => {
	it("loads the storyboard with the token in its URL, and previews the frame under the pointer", async () => {
		const requests = stubFetch();
		const { view, pointAt } = mountPlayer({ storyboard: STORYBOARD, token: "viewer-token" });
		try {
			await view.settle();
			expect(requests.map((request) => request.url)).toEqual([`${STORYBOARD}?token=viewer-token`]);

			pointAt(20);
			const preview = view.part("seek-preview") as HTMLElement;
			expect(preview.isConnected).toBe(true);
			expect(preview.textContent).toBe("0:12");
			expect(preview.getAttribute("aria-hidden")).toBe("true");
			expect(preview.style.getPropertyValue("--dvltr-preview-x")).toBe("10%");
			expect(preview.style.getPropertyValue("--dvltr-preview-position")).toBe("-160px 0px");
			expect(preview.style.getPropertyValue("--dvltr-preview-image")).toBe(
				'url("https://cdn.example.com/v1/media/public/video/v1/sprite-0.jpg")',
			);

			view.part("seek")?.dispatchEvent(new MouseEvent("pointerleave"));
			expect(view.state.preview).toBeNull();
			expect(preview.isConnected).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("fetches the sprites with the session secret and shows them as blobs it frees when the player goes", async () => {
		const requests = stubFetch();
		// jsdom has no blob URLs.
		const jsdomUrl = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
		const revokeObjectURL = vi.fn();
		Object.assign(URL, { createObjectURL: () => "blob:sprite-0", revokeObjectURL });
		try {
			const { view, pointAt } = mountPlayer({ storyboard: STORYBOARD, token: "viewer-token", sessionSecret: "secret" });
			await view.settle();
			await view.settle();
			expect(requests.map((request) => request.headers)).toEqual([
				{ "X-Devultur-Session": "secret" },
				{ "X-Devultur-Session": "secret" },
			]);
			pointAt(5);
			expect(view.part("seek-preview")?.style.getPropertyValue("--dvltr-preview-image")).toBe('url("blob:sprite-0")');

			view.unmount();
			expect(revokeObjectURL).toHaveBeenCalledWith("blob:sprite-0");
		} finally {
			Object.assign(URL, jsdomUrl);
		}
	});

	it("stops loading when the player goes: no sprite is requested after", async () => {
		const urls: string[] = [];
		let answerStoryboard = () => {};
		vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
			urls.push(url);
			// Like the browser's fetch: an abort before the answer rejects it.
			return new Promise<Response>((resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
				answerStoryboard = () => resolve(new Response(STORYBOARD_VTT, { status: 200 }));
			});
		});
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const { view } = mountPlayer({ storyboard: STORYBOARD, sessionSecret: "secret" });

		view.unmount();
		answerStoryboard();
		await settle();

		expect(urls).toEqual([STORYBOARD]);
		expect(warn).not.toHaveBeenCalled();
	});

	it("previews nothing without a storyboard, or while it loads", () => {
		stubFetch();
		const withoutStoryboard = mountPlayer();
		withoutStoryboard.pointAt(100);
		expect(withoutStoryboard.view.state.preview).toBeNull();
		withoutStoryboard.view.unmount();

		vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
		const loading = mountPlayer({ storyboard: STORYBOARD });
		try {
			loading.pointAt(100);
			expect(loading.view.state.preview).toBeNull();
			expect(loading.view.part("seek-preview")?.isConnected).toBe(false);
		} finally {
			loading.view.unmount();
		}
	});
});

describe("playback metrics", () => {
	function stubBeacons() {
		const requests = stubFetch();
		// No sendBeacon: the beacon falls back to fetch, where the test reads it.
		Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: () => false });
		return () =>
			requests
				.filter((request) => request.url.endsWith("/v1/metrics/playback"))
				.map((request) => ({ url: request.url, ...JSON.parse(String(request.body)) }));
	}

	it("sends a view's beacon to the delivery host when the video ends, with the media key and no token that isn't a viewer token", async () => {
		const beacons = stubBeacons();
		const { view, video } = mountPlayer({ token: "opaque-api-key" });
		try {
			await view.api.play();
			video.dispatchEvent(new Event("playing"));
			video.currentTime = 120;
			video.dispatchEvent(new Event("timeupdate"));
			video.dispatchEvent(new Event("ended"));

			expect(beacons()).toEqual([
				expect.objectContaining({
					url: "https://cdn.example.com/v1/metrics/playback",
					key: "public/video/v1/clip.mp4",
					engine: "progressive",
					viewStart: 1,
				}),
			]);
			expect(beacons()[0]).not.toHaveProperty("token");
		} finally {
			view.unmount();
		}
	});

	it("follows the element that took the old one's place, even when the old one lets go after", () => {
		const beacons = stubBeacons();
		const metrics = createMetricsControl(() => ({ src: SRC }));
		const [first, second] = [document.createElement("video"), document.createElement("video")];
		loadMetadata(second, 120);
		const releaseFirst = metrics.attach(first);
		metrics.attach(second);
		releaseFirst();

		for (const type of ["play", "playing", "ended"]) second.dispatchEvent(new Event(type));

		expect(beacons()).toEqual([expect.objectContaining({ key: "public/video/v1/clip.mp4", viewStart: 1 })]);
		metrics.stop();
	});

	it("sends nothing with metrics off, or for a source that isn't a delivery URL", async () => {
		const beacons = stubBeacons();
		for (const options of [{ metrics: false }, { src: "https://other.example.com/clip.mp4" }]) {
			const { view, video } = mountPlayer(options);
			await view.api.play();
			video.dispatchEvent(new Event("playing"));
			video.dispatchEvent(new Event("ended"));
			view.unmount();
		}
		expect(beacons()).toEqual([]);
	});
});
