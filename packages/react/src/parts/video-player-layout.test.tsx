// @vitest-environment jsdom
// The player a root without children lays out: every part, icons in its buttons, and the big play button.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoPlayer as RootVideoPlayer } from "../index";
import { createVideoPlayerController, VideoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const OTHER_SRC = "https://cdn.example.com/other.mp4";
const CAPTIONS = [{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" }];

// jsdom has no media playback: play() and pause() fire the events a browser would, and load() does nothing.
const paused = new WeakMap<HTMLMediaElement, boolean>();

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
	HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
		const wasPaused = paused.get(this) ?? true;
		paused.set(this, false);
		if (wasPaused) this.dispatchEvent(new Event("play"));
		return Promise.resolve();
	};
	HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
		const wasPaused = paused.get(this) ?? true;
		paused.set(this, true);
		if (!wasPaused) this.dispatchEvent(new Event("pause"));
	};
	Object.defineProperty(HTMLMediaElement.prototype, "paused", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return paused.get(this) ?? true;
		},
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const slotted = (container: HTMLElement, slot: string) => container.querySelectorAll(`[data-slot="${slot}"]`);
const bigPlay = (container: HTMLElement) => container.querySelector('[data-slot="video-player-big-play"]');

async function press(el: Element) {
	await act(async () => {
		fireEvent.click(el);
		await settle();
	});
}

describe("the video player's own layout", () => {
	it("lays out every part, with the menus that have something to offer", () => {
		const { container } = render(<VideoPlayer src={SRC} captions={CAPTIONS} metrics={false} />);

		for (const slot of [
			"video-player-video",
			"video-player-controls",
			"video-player-seek",
			"video-player-time",
			"video-player-mute",
			"video-player-volume",
			"video-player-speed-menu",
			"video-player-captions-menu",
			"video-player-fullscreen",
		]) {
			expect(slotted(container, slot), slot).toHaveLength(1);
		}
		// The quality menu waits for an HLS source's renditions.
		expect(slotted(container, "video-player-quality-menu")).toHaveLength(0);
		expect(screen.getByRole("button", { name: "Play" }).querySelector("svg")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Mute" }).querySelector("svg")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Fullscreen" }).querySelector("svg")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Captions: Off" }).querySelector("svg")).toBeTruthy();
	});

	it("puts children in its place", () => {
		const { container } = render(
			<VideoPlayer src={SRC} metrics={false}>
				<p>Mine</p>
			</VideoPlayer>,
		);

		expect(screen.getByText("Mine")).toBeTruthy();
		expect(container.querySelector("video")).toBeNull();
	});

	it("shows the big play button, hidden from screen readers, until the video first plays", async () => {
		const { container } = render(<VideoPlayer src={SRC} metrics={false} />);
		const button = bigPlay(container);
		expect(button?.getAttribute("aria-hidden")).toBe("true");
		expect(button?.getAttribute("tabindex")).toBe("-1");

		await press(button as Element);
		expect(bigPlay(container)).toBeNull();
		expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();

		await press(screen.getByRole("button", { name: "Pause" }));
		expect(bigPlay(container)).toBeNull();
	});

	it("shows it until a video that starts further in plays", async () => {
		const { container } = render(<VideoPlayer src={SRC} initialTime={42} metrics={false} />);
		const video = container.querySelector("video") as HTMLVideoElement;
		act(() => {
			video.currentTime = 42;
			video.dispatchEvent(new Event("timeupdate"));
		});
		// Anything that renders the player again, as muting does, still finds it unplayed.
		await press(screen.getByRole("button", { name: "Mute" }));

		expect(bigPlay(container)).toBeTruthy();
	});

	it("shows it again for another source, even one that comes while playing", async () => {
		const { container, rerender } = render(<VideoPlayer src={SRC} metrics={false} />);
		await press(bigPlay(container) as Element);
		expect(bigPlay(container)).toBeNull();

		rerender(<VideoPlayer src={OTHER_SRC} metrics={false} />);
		await act(settle);

		expect(bigPlay(container)).toBeTruthy();
	});

	it("sends the focus to the player when it leaves with it, played from elsewhere", async () => {
		const player = createVideoPlayerController();
		const { container } = render(<VideoPlayer src={SRC} metrics={false} controller={player} />);
		const root = screen.getByRole("group", { name: "Video player" });
		expect(root.hasAttribute("data-started")).toBe(false);
		(bigPlay(container) as HTMLElement).focus();

		await act(async () => {
			await player.play();
			await settle();
		});

		expect(bigPlay(container)).toBeNull();
		expect(root.hasAttribute("data-started")).toBe(true);
		expect(document.activeElement).toBe(root);
	});

	it("hands the focus to the player when pressed, so its keys work", async () => {
		const { container } = render(<VideoPlayer src={SRC} metrics={false} />);
		const button = bigPlay(container) as HTMLElement;
		button.focus();

		await press(button);

		expect(document.activeElement).toBe(screen.getByRole("group", { name: "Video player" }));
	});

	it("shows a cue's markup as text, never as elements", async () => {
		const vtt =
			"WEBVTT\n\n00:00:00.000 --> 00:00:10.000\n<img src=x onerror=alert(1)>Hola &lt;b onclick=alert(1)&gt;\n";
		vi.stubGlobal("fetch", async () => new Response(vtt, { status: 200 }));
		const { container } = render(<VideoPlayer src={SRC} captions={CAPTIONS} defaultCaption="es" metrics={false} />);
		await act(settle);

		const caption = slotted(container, "video-player-caption")[0];
		expect(caption?.textContent).toBe("Hola <b onclick=alert(1)>");
		expect(container.querySelector("img, b")).toBeNull();
	});

	it("is the component the package's root exports", () => {
		expect(RootVideoPlayer).toBe(VideoPlayer);
	});
});
