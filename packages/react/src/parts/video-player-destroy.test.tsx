// @vitest-environment jsdom
// A player that leaves the page: its view's last beacon goes out with the engine the view played on.
import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { VideoPlayer, VideoPlayerVideo } from "./video-player";

const calls: string[] = [];

// The mocks reach the player through the root vitest config, which resolves `@devultur/primitives` to its source.
// The source plays through an engine until it's detached, as hls.js does.
vi.mock("../../../primitives/src/video-player/media-source", () => ({
	attachSource: (_video: HTMLVideoElement, options: { onEngine?: (engine: object | null) => void }) => {
		options.onEngine?.({});
		return {
			setQuality: () => {},
			detach: () => options.onEngine?.(null),
		};
	},
}));

// What the view's metrics follow, and when its last beacon goes.
vi.mock("../../../primitives/src/video-player/metrics", () => ({
	createMetricsControl: () => {
		let engine = "the element";
		const beacon = () => calls.push(`last beacon from ${engine}`);
		return {
			attach: () => beacon,
			update: () => {},
			setHls: (hls: object | null) => {
				engine = hls ? "hls.js" : "the element";
			},
			stop: beacon,
		};
	},
}));

afterEach(() => {
	calls.length = 0;
});

it("sends the last beacon with the engine the view played on, as it leaves the page", async () => {
	const view = render(
		<VideoPlayer src="https://cdn.example.com/clip.m3u8">
			<VideoPlayerVideo />
		</VideoPlayer>,
	);
	view.unmount();
	await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

	expect(calls[0]).toBe("last beacon from hls.js");
});
