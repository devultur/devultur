// @vitest-environment jsdom
// The seek bar's drag: what the bar and the time show while it lasts, and when the video seeks, or doesn't.

import { act, cleanup, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, vi } from "vitest";
import { VideoPlayer, VideoPlayerSeek, VideoPlayerTime, VideoPlayerVideo } from "./video-player";

export const SRC = "https://cdn.example.com/clip.mp4";
const durations = new WeakMap<HTMLMediaElement, number>();
const times = new WeakMap<HTMLMediaElement, number>();

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
	Object.defineProperty(HTMLMediaElement.prototype, "duration", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return durations.get(this) ?? Number.NaN;
		},
	});
	Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return times.get(this) ?? 0;
		},
		set(this: HTMLMediaElement, seconds: number) {
			times.set(this, seconds);
		},
	});
	// jsdom lays nothing out: every element is 100 px wide, so a pointer at x = 50 is halfway along the bar.
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
		DOMRect.fromRect({ x: 0, y: 0, width: 100, height: 10 }),
	);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

export const pointer = (x: number, pointerId = 1) => ({
	clientX: x,
	clientY: 5,
	button: 0,
	buttons: 1,
	pointerId,
	pointerType: "mouse",
});

// A video, two minutes long unless said otherwise, playing at 0:10 unless said otherwise.
export async function renderSeekBar({ duration = 120, at = 10 } = {}) {
	const view = render(
		<VideoPlayer src={SRC}>
			<VideoPlayerVideo />
			<VideoPlayerSeek />
			<VideoPlayerTime />
		</VideoPlayer>,
	);
	const video = view.container.querySelector("video") as HTMLVideoElement;
	await act(async () => {
		durations.set(video, duration);
		video.dispatchEvent(new Event("loadedmetadata"));
		times.set(video, at);
		video.dispatchEvent(new Event("timeupdate"));
		await settle();
	});
	const control = view.container.querySelector("[data-slot='slider-control']") as HTMLElement;
	const playTo = (seconds: number) =>
		act(async () => {
			times.set(video, seconds);
			video.dispatchEvent(new Event("timeupdate"));
			await settle();
		});
	const thumb = view.container.querySelector("[data-slot='slider-thumb']") as HTMLElement;
	return {
		rerender: (next: React.ReactNode) => view.rerender(next),
		video,
		control,
		thumb,
		playTo,
		seek: screen.getByRole("slider", { name: "Seek" }),
	};
}

export const time = () => document.querySelector("[data-slot='video-player-time']")?.textContent;
export const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));
