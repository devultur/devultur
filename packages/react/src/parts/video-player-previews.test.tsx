// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VideoPlayer, VideoPlayerSeek, VideoPlayerVideo } from "./video-player";

const SRC = "https://cdn.example.com/v1/media/public/video/v1/clip.mp4";
const STORYBOARD = "https://cdn.example.com/v1/media/public/video/v1/storyboard.vtt";
const STORYBOARD_VTT = "WEBVTT\n\n00:00:00.000 --> 00:02:00.000\nsprite-0.jpg#xywh=0,0,160,90\n";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function stubFetch() {
	const urls: string[] = [];
	vi.stubGlobal("fetch", async (url: string) => {
		urls.push(url);
		return new Response(STORYBOARD_VTT, { status: 200 });
	});
	return urls;
}

function renderPlayer(props: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) {
	const view = render(
		<VideoPlayer src={SRC} {...props}>
			<VideoPlayerVideo />
			<VideoPlayerSeek />
		</VideoPlayer>,
	);
	const video = view.container.querySelector("video") as HTMLVideoElement;
	const seek = view.container.querySelector("[data-slot='video-player-seek']") as HTMLElement;
	seek.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 20 });
	// jsdom plays nothing: the video gets its length here.
	Object.defineProperty(video, "duration", { configurable: true, value: 120 });
	act(() => {
		video.dispatchEvent(new Event("durationchange"));
	});
	return { ...view, video, seek };
}

describe("video player previews and metrics", () => {
	it("previews the storyboard frame and time under the pointer on the seek bar", async () => {
		stubFetch();
		const { container, seek } = renderPlayer({ storyboard: STORYBOARD });
		await act(settle);
		const preview = () => container.querySelector<HTMLElement>("[data-slot='video-player-seek-preview']");

		await act(async () => fireEvent.pointerMove(seek, { clientX: 150 }));
		expect(preview()?.textContent).toBe("1:30");
		expect(preview()?.style.getPropertyValue("--dvltr-preview-x")).toBe("75%");

		await act(async () => fireEvent.pointerLeave(seek));
		expect(preview()).toBeNull();
	});

	it("sends a view's playback metrics for a delivery URL, and none with metrics={false}", async () => {
		const beacons = stubBeacons();
		const measured = renderPlayer({});
		act(() => {
			for (const type of ["play", "playing", "ended"]) measured.video.dispatchEvent(new Event(type));
		});
		measured.unmount();
		expect(beacons()).toEqual([
			expect.objectContaining({ url: "https://cdn.example.com/v1/metrics/playback", key: "public/video/v1/clip.mp4" }),
		]);

		const optedOut = renderPlayer({ metrics: false });
		act(() => {
			for (const type of ["play", "playing", "ended"]) optedOut.video.dispatchEvent(new Event(type));
		});
		expect(beacons()).toHaveLength(1);
	});

	it("keeps one view when only the token in the file's URL changes", async () => {
		const beacons = stubBeacons();
		const view = renderPlayer({ src: `${SRC}?token=first` });
		act(() => {
			view.video.dispatchEvent(new Event("play"));
			view.video.dispatchEvent(new Event("playing"));
		});

		view.rerender(
			<VideoPlayer src={`${SRC}?token=refreshed`}>
				<VideoPlayerVideo />
				<VideoPlayerSeek />
			</VideoPlayer>,
		);
		// The file's URL changed, so the element loads it again and plays on.
		act(() => {
			for (const type of ["play", "playing", "ended"]) view.video.dispatchEvent(new Event(type));
		});

		const sent = beacons();
		expect(sent.length).toBeGreaterThan(0);
		expect(new Set(sent.map((beacon) => beacon.viewId)).size).toBe(1);
		expect(sent.filter((beacon) => beacon.viewStart === 1)).toHaveLength(1);
	});
});

// The beacons sent, read from fetch: without sendBeacon, a beacon falls back to it.
function stubBeacons() {
	const requests: Array<{ url: string; body: string }> = [];
	vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
		requests.push({ url, body: String(init?.body ?? "") });
		return new Response(STORYBOARD_VTT, { status: 200 });
	});
	Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: () => false });
	return () =>
		requests
			.filter((request) => request.url.endsWith("/v1/metrics/playback"))
			.map((request) => ({ url: request.url, ...JSON.parse(request.body) }));
}
