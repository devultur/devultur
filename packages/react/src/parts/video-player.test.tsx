// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { checkPattern, settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import {
	VideoPlayer,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerPlay,
	VideoPlayerSeek,
	VideoPlayerTime,
	VideoPlayerVideo,
	VideoPlayerVolume,
} from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";

// jsdom has no media playback: play() and pause() fire the events a browser would, load() does nothing, and the
// duration is set here.
const paused = new WeakMap<HTMLMediaElement, boolean>();
const durations = new WeakMap<HTMLMediaElement, number>();

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
	// As in a browser: `play` fires only from paused, `pause` only from playing.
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
	Object.defineProperty(HTMLMediaElement.prototype, "duration", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return durations.get(this) ?? Number.NaN;
		},
	});
});

afterEach(cleanup);

function renderPlayer(props: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) {
	const view = render(
		<VideoPlayer src={SRC} {...props}>
			<VideoPlayerVideo />
			<VideoPlayerPlay />
			<VideoPlayerSeek />
			<VideoPlayerTime />
			<VideoPlayerMute />
			<VideoPlayerVolume />
			<VideoPlayerFullscreen />
		</VideoPlayer>,
	);
	const video = view.container.querySelector("video") as HTMLVideoElement;
	const loadMetadata = (duration: number) =>
		act(() => {
			durations.set(video, duration);
			video.dispatchEvent(new Event("loadedmetadata"));
			video.dispatchEvent(new Event("durationchange"));
		});
	return { ...view, video, loadMetadata };
}

describe("video player parts", () => {
	it("renders each part with its data-slot, the source in the video, and nothing React warns about", () => {
		const consoleError = vi.spyOn(console, "error");
		const { container, video } = renderPlayer();

		expect(consoleError).not.toHaveBeenCalled();
		expect(video.hasAttribute("playsinline")).toBe(true);

		expect(video.getAttribute("src")).toBe(SRC);
		const slots = [...container.querySelectorAll("[data-slot^='video-player']")].map((el) =>
			el.getAttribute("data-slot"),
		);
		expect(slots).toEqual([
			"video-player",
			"video-player-video",
			"video-player-play",
			"video-player-seek",
			"video-player-time",
			"video-player-mute",
			"video-player-volume",
			"video-player-fullscreen",
		]);
		expect(screen.getByRole("group", { name: "Video player" })).toBeTruthy();
	});

	it("plays from its play button, named after the next action", async () => {
		renderPlayer({ labels: { play: "Reproducir", pause: "Pausar" } });

		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reproducir" })));

		expect(screen.getByRole("button", { name: "Pausar" }).hasAttribute("data-playing")).toBe(true);
		expect(screen.getByRole("group", { name: "Video player" }).hasAttribute("data-playing")).toBe(true);
	});

	it("seeks with a slider screen readers and the keyboard can use, and shows the time", async () => {
		const { video, loadMetadata, container } = renderPlayer();
		const seek = () => screen.getByRole("slider", { name: "Seek" });
		expect(seek().hasAttribute("disabled")).toBe(true);

		loadMetadata(120);
		expect(screen.getByText("0:00 / 2:00")).toBeTruthy();
		await act(async () => {
			fireEvent.keyDown(seek(), { key: "PageUp" });
			await settle();
		});

		expect(video.currentTime).toBe(10);
		expect(seek().getAttribute("aria-valuetext")).toBe("0:10 / 2:00");
		await checkPattern(container.querySelector("[data-slot='video-player-seek']") as HTMLElement, "slider");
	});

	it("takes classes from its state, and an element of the app's own through render", async () => {
		render(
			<VideoPlayer src={SRC} className={(state) => (state.playing ? "is-playing" : "is-paused")}>
				<VideoPlayerVideo />
				<VideoPlayerPlay render={<button type="button" data-name="big-play" />}>▶</VideoPlayerPlay>
			</VideoPlayer>,
		);
		const play = screen.getByRole("button", { name: "Play" });
		expect(play.getAttribute("data-name")).toBe("big-play");
		expect(screen.getByRole("group").className).toBe("is-paused");

		await act(async () => fireEvent.click(play));

		expect(screen.getByRole("group").className).toBe("is-playing");
	});
});

describe("video player parts with an agent", () => {
	it("lets an agent read the player and seek it through @devultur/react/agent", async () => {
		const agent = createAgent();
		const { video, loadMetadata } = renderPlayer();
		loadMetadata(120);

		const player = agent.snapshot().find((component) => component.component === "video-player");
		expect(player).toMatchObject({ label: "Video player", actions: expect.arrayContaining(["seek", "play"]) });
		await act(async () => {
			await agent.act({ steps: [{ ref: "Video player", action: "seek", args: [90] }] });
		});

		expect(video.currentTime).toBe(90);
		expect(screen.getByText("1:30 / 2:00")).toBeTruthy();
	});
});
