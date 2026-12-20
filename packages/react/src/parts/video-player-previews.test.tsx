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
	it.each(["ltr", "rtl"])("positions the %s preview under the pointer", async (direction) => {
		stubFetch();
		const { container, seek } = renderPlayer({ storyboard: STORYBOARD });
		await act(settle);
		seek.style.direction = direction;
		const preview = () => container.querySelector<HTMLElement>("[data-slot='video-player-seek-preview']");

		await act(async () => fireEvent.pointerMove(seek, { clientX: 150 }));
		expect(preview()?.textContent).toBe(direction === "rtl" ? "0:30" : "1:30");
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

	it("sends the last beacon of a view that ends on a new source with that view's own token", async () => {
		const beacons = stubBeacons();
		const [firstToken, nextToken] = ["first.viewer.token", "next.viewer.token"];
		const view = renderPlayer({ token: firstToken });
		act(() => {
			view.video.dispatchEvent(new Event("play"));
			view.video.dispatchEvent(new Event("playing"));
		});

		view.rerender(
			<VideoPlayer src="https://cdn.example.com/v1/media/public/video/v1/next.mp4" token={nextToken}>
				<VideoPlayerVideo />
				<VideoPlayerSeek />
			</VideoPlayer>,
		);

		expect(beacons()).toEqual([expect.objectContaining({ key: "public/video/v1/clip.mp4", token: firstToken })]);
	});

	it("sends the credentials only to a storyboard on the video's origin", async () => {
		const urls = stubFetch();
		renderPlayer({ storyboard: "https://storyboards.elsewhere.example/storyboard.vtt", token: "viewer-token" });
		await act(settle);
		expect(urls).toEqual(["https://storyboards.elsewhere.example/storyboard.vtt"]);
	});

	it("waits for the video's URL to load the storyboard, then sends the credentials only on its origin", async () => {
		const urls = stubFetch();
		const view = renderPlayer({ src: undefined, storyboard: STORYBOARD, token: "viewer-token" });
		await act(settle);
		expect(urls).toEqual([]);

		view.rerender(
			<VideoPlayer src={SRC} storyboard={STORYBOARD} token="viewer-token">
				<VideoPlayerVideo />
				<VideoPlayerSeek />
			</VideoPlayer>,
		);
		await act(settle);
		expect(urls).toEqual([`${STORYBOARD}?token=viewer-token`]);
	});

	it("loads a storyboard elsewhere once the video's URL comes, without the credentials", async () => {
		const urls = stubFetch();
		const elsewhere = "https://storyboards.elsewhere.example/storyboard.vtt";
		const view = renderPlayer({ src: undefined, storyboard: elsewhere, token: "viewer-token" });
		await act(settle);
		view.rerender(
			<VideoPlayer src={SRC} storyboard={elsewhere} token="viewer-token">
				<VideoPlayerVideo />
				<VideoPlayerSeek />
			</VideoPlayer>,
		);
		await act(settle);
		expect(urls).toEqual([elsewhere]);
	});

	it("loads the storyboard once when only the token in the video's URL changes", async () => {
		const urls = stubFetch();
		const view = renderPlayer({ src: `${SRC}?token=first`, storyboard: STORYBOARD });
		await act(settle);
		view.rerender(
			<VideoPlayer src={`${SRC}?token=refreshed`} storyboard={STORYBOARD}>
				<VideoPlayerVideo />
				<VideoPlayerSeek />
			</VideoPlayer>,
		);
		await act(settle);
		// The new file's length, as the element reports it once it loads.
		act(() => {
			view.video.dispatchEvent(new Event("durationchange"));
		});
		await act(async () => fireEvent.pointerMove(view.seek, { clientX: 150 }));

		expect(urls).toEqual([STORYBOARD]);
		expect(view.container.querySelector("[data-slot='video-player-seek-preview']")?.textContent).toBe("1:30");
	});

	it("keeps the frames showing while a new token loads the storyboard again", async () => {
		const urls: string[] = [];
		let answer = (_response: Response) => {};
		vi.stubGlobal("fetch", (url: string) => {
			urls.push(url);
			if (urls.length === 1) return Promise.resolve(new Response(STORYBOARD_VTT, { status: 200 }));
			return new Promise<Response>((resolve) => {
				answer = resolve;
			});
		});
		const view = renderPlayer({ storyboard: STORYBOARD, token: "first" });
		await act(settle);
		const preview = () => view.container.querySelector<HTMLElement>("[data-slot='video-player-seek-preview']");

		view.rerender(
			<VideoPlayer src={SRC} storyboard={STORYBOARD} token="refreshed">
				<VideoPlayerVideo />
				<VideoPlayerSeek />
			</VideoPlayer>,
		);
		await act(async () => fireEvent.pointerMove(view.seek, { clientX: 150 }));
		expect(preview()?.textContent).toBe("1:30");

		await act(async () => answer(new Response(STORYBOARD_VTT.replace("sprite-0", "sprite-1"), { status: 200 })));
		await act(settle);
		expect(urls).toEqual([`${STORYBOARD}?token=first`, `${STORYBOARD}?token=refreshed`]);
		expect(preview()?.style.getPropertyValue("--dvltr-preview-image")).toContain("sprite-1.jpg");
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
