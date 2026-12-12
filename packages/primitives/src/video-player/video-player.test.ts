// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAgent } from "@ui-sdk/core/agent";
import { checkServer, mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createVideoPlayerController, type VideoPlayerOptions, videoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const MARKUP = `<root><video as="video"></video><play>Play</play><mute>Mute</mute><fullscreen>Full</fullscreen></root>`;

// jsdom has no media playback: play() and pause() fire the events a browser would, and the media's own clock is set
// through these properties.
const paused = new WeakMap<HTMLMediaElement, boolean>();
const durations = new WeakMap<HTMLMediaElement, number>();

beforeEach(() => {
	HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
		paused.set(this, false);
		this.dispatchEvent(new Event("play"));
		return Promise.resolve();
	};
	HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
		paused.set(this, true);
		this.dispatchEvent(new Event("pause"));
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

afterEach(() => {
	document.body.innerHTML = "";
});

function loadMetadata(video: HTMLVideoElement, duration: number) {
	durations.set(video, duration);
	video.dispatchEvent(new Event("loadedmetadata"));
	video.dispatchEvent(new Event("durationchange"));
}

function mountPlayer(options: VideoPlayerOptions = {}) {
	const view = mount(videoPlayer, { src: SRC, ...options }, MARKUP);
	const video = view.part("video") as HTMLVideoElement;
	return { view, video };
}

describe("videoPlayer", () => {
	it("loads its source into the video part and mirrors the element's state", async () => {
		const { view, video } = mountPlayer();
		try {
			expect(video.tagName).toBe("VIDEO");
			expect(video.hasAttribute("playsinline")).toBe(true);
			expect(video.getAttribute("src")).toBe(SRC);
			loadMetadata(video, 120);
			video.currentTime = 30;
			video.dispatchEvent(new Event("timeupdate"));

			expect(view.state).toMatchObject({ duration: 120, currentTime: 30, playing: false });
			expect(view.root.getAttribute("role")).toBe("group");
			expect(view.root.getAttribute("aria-label")).toBe("Video player");
			expect(view.root.hasAttribute("data-paused")).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("plays and pauses from its play part, and names it after the next action", async () => {
		const { view } = mountPlayer({ labels: { play: "Reproducir", pause: "Pausar" } });
		try {
			const play = view.part("play") as HTMLElement;
			expect(play.getAttribute("aria-label")).toBe("Reproducir");

			await view.click(play);
			expect(view.state.playing).toBe(true);
			expect(play.getAttribute("aria-label")).toBe("Pausar");
			expect(view.root.hasAttribute("data-playing")).toBe(true);

			await view.click(play);
			expect(view.state.playing).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("seeks within the video and refuses what isn't a time", () => {
		const { view, video } = mountPlayer();
		try {
			loadMetadata(video, 120);
			view.api.seek(500);
			expect(video.currentTime).toBe(120);
			view.api.seek(-5);
			expect(video.currentTime).toBe(0);
			expect(() => view.api.seek(Number.NaN)).toThrow("seek must be a number.");
		} finally {
			view.unmount();
		}
	});

	it("starts at initialTime once the metadata loads, only the first time", () => {
		const { view, video } = mountPlayer({ initialTime: 42 });
		try {
			loadMetadata(video, 120);
			expect(video.currentTime).toBe(42);
			video.currentTime = 10;
			loadMetadata(video, 120);
			expect(video.currentTime).toBe(10);
		} finally {
			view.unmount();
		}
	});

	it("takes only the speeds and qualities it offers, and names the ones it does", () => {
		const { view, video } = mountPlayer();
		try {
			view.api.setPlaybackRate(1.5);
			expect(video.playbackRate).toBe(1.5);
			expect(() => view.api.setPlaybackRate(3)).toThrow("No speed 3. Speeds: 0.5, 0.75, 1, 1.25, 1.5, 2.");
			expect(() => view.api.setQuality(2)).toThrow("No quality 2. Qualities: -1 (automatic).");
		} finally {
			view.unmount();
		}
	});

	it("mutes and unmutes from its mute part, and unmutes when the volume goes up", async () => {
		const { view, video } = mountPlayer();
		try {
			await view.click(view.part("mute") as HTMLElement);
			video.dispatchEvent(new Event("volumechange"));
			expect(view.state.muted).toBe(true);
			expect((view.part("mute") as HTMLElement).getAttribute("aria-label")).toBe("Unmute");

			view.api.setVolume(0.4);
			video.dispatchEvent(new Event("volumechange"));
			expect(view.state).toMatchObject({ volume: 0.4, muted: false });
		} finally {
			view.unmount();
		}
	});

	it("is driven from outside its parts by a controller", async () => {
		const controller = createVideoPlayerController();
		const { view } = mountPlayer({ controller });
		try {
			await controller.play();
			expect(view.state.playing).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("is styled only through parts it has", () => {
		const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
		const styled = new Set([...css.matchAll(/data-slot="(video-player[a-z-]*)"/g)].map(([, slot]) => slot));
		const html = checkServer(
			videoPlayer,
			{},
			`<root><video as="video"></video><controls><play></play><seek></seek><time></time><mute></mute><volume></volume><fullscreen></fullscreen></controls></root>`,
		);
		const rendered = new Set([...html.matchAll(/data-slot="([a-z-]+)"/g)].map(([, slot]) => slot));

		expect(styled.size).toBeGreaterThan(5);
		for (const slot of styled) expect(rendered, `styles.css styles ${slot}`).toContain(slot);
	});

	it("renders on the server without reading browser globals", () => {
		const html = checkServer(videoPlayer, { src: SRC }, MARKUP);
		expect(html).toContain('aria-label="Video player"');
		expect(html).toContain('aria-label="Play"');
	});
});

describe("videoPlayer with an agent", () => {
	it("shows an agent its state and the actions it can call, and plays and seeks when asked", async () => {
		const agent = createAgent();
		const { view, video } = mountPlayer();
		try {
			loadMetadata(video, 120);
			const [player] = agent.snapshot().filter((component) => component.component === "video-player");
			expect(player).toMatchObject({
				label: "Video player",
				actions: expect.arrayContaining(["play", "pause", "seek", "setPlaybackRate", "setQuality"]),
				playing: false,
				currentTime: 0,
				duration: 120,
				playbackRate: 1,
			});

			const result = await agent.act({
				steps: [
					{ ref: "Video player", action: "seek", args: [75] },
					{ ref: "Video player", action: "play", args: [] },
				],
			});
			expect(result).toMatchObject({ ok: true });
			expect(video.currentTime).toBe(75);
			expect(view.state.playing).toBe(true);
		} finally {
			view.unmount();
		}
	});
});
