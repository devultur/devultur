// @vitest-environment jsdom
// How far the controls reach up, written on the player, with more than one `VideoPlayerControls` coming and going.

import { act, cleanup, render } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VideoPlayer, VideoPlayerControls, VideoPlayerPlay, VideoPlayerVideo } from "./video-player";

const REACH = "--dvltr-controls-reach";

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
	// A player laid out: one measuring 0 is hidden, and gets nothing written.
	vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(450);
	// jsdom has none: one that calls back as a browser does once an observed element lays out.
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(private readonly listener: () => void) {}
			observe() {
				queueMicrotask(() => this.listener());
			}
			unobserve() {}
			disconnect() {}
		},
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function Player({ isLive }: { isLive: boolean }) {
	return (
		<VideoPlayer src="https://cdn.example.com/clip.mp4" aria-label="Lesson">
			<VideoPlayerVideo />
			{isLive && <VideoPlayerControls id="live-bar">Live</VideoPlayerControls>}
			<VideoPlayerControls>
				<VideoPlayerPlay />
			</VideoPlayerControls>
		</VideoPlayer>
	);
}

it("keeps the reach of the controls left when one of two groups goes, each its own part", async () => {
	const view = render(<Player isLive />);
	await act(settle);
	const root = view.container.querySelector<HTMLElement>('[data-slot="video-player"]') as HTMLElement;
	// jsdom lays the groups out nowhere, so they reach 0: written, not left to the stylesheet's fallbacks.
	expect(root.style.getPropertyValue(REACH)).toBe("0px");
	// Keyed by its `id`, which still reaches the element; none is added where there's none.
	const ids = Array.from(root.querySelectorAll('[data-slot="video-player-controls"]'), (group) => group.id);
	expect(ids).toEqual(["live-bar", ""]);

	view.rerender(<Player isLive={false} />);
	await act(settle);
	expect(root.querySelectorAll('[data-slot="video-player-controls"]')).toHaveLength(1);
	expect(root.style.getPropertyValue(REACH)).toBe("0px");

	view.unmount();
	await act(settle);
	expect(root.style.getPropertyValue(REACH)).toBe("");
});
