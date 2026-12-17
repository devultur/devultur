// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAgent } from "@ui-sdk/core/agent";
import { checkServer, mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMetadata, stubMediaPlayback } from "./jsdom-media";
import { createVideoPlayerController, type VideoPlayerOptions, videoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const MARKUP = `<root><video as="video"></video><play>Play</play><mute>Mute</mute><fullscreen>Full</fullscreen></root>`;

beforeEach(stubMediaPlayback);

afterEach(() => {
	document.body.innerHTML = "";
});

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
			expect(video.getAttribute("tabindex")).toBe("-1");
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

	it("plays from a click on the video and gives the focus to the player, not the video", async () => {
		const { view, video } = mountPlayer();
		const focus = vi.spyOn(view.root, "focus");
		try {
			await view.click(video);
			expect(view.state.playing).toBe(true);
			// A focused video would show as focused on the next key press, and hold the controls in sight.
			expect(document.activeElement).toBe(view.root);
			// Without a ring: a script's focus would show one after a click.
			expect(focus).toHaveBeenCalledWith(expect.objectContaining({ focusVisible: false }));

			// A press that ends elsewhere, with no click, doesn't focus it either. Its pointer event goes on as it came,
			// to the player's wake and the page.
			const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
			video.dispatchEvent(press);
			expect(press.defaultPrevented).toBe(true);
			const pointer = new MouseEvent("pointerdown", { bubbles: true, cancelable: true });
			video.dispatchEvent(pointer);
			expect(pointer.defaultPrevented).toBe(false);
		} finally {
			view.unmount();
		}
	});

	// Its tracks are a list in its state, so the action that picks one is named after `caption`: ui-sdk's agent would
	// take a `setCaptions` for a list setter and wrap the locale in an array.
	it("lets an agent show and hide captions by locale", async () => {
		vi.stubGlobal("fetch", async () => new Response("WEBVTT\n", { status: 200 }));
		const agent = createAgent();
		const { view } = mountPlayer({
			captions: [
				{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
				{ locale: "en", label: "English", src: "https://cdn.example.com/en.vtt" },
			],
		});
		try {
			const shown = await agent.act({ steps: [{ ref: "Video player", action: "setCaption", args: ["es"] }] });
			expect(shown).toMatchObject({ ok: true });
			expect(view.state.caption).toBe("es");

			const hidden = await agent.act({ steps: [{ ref: "Video player", action: "setCaption", args: [null] }] });
			expect(hidden).toMatchObject({ ok: true });
			expect(view.state.caption).toBeNull();
		} finally {
			view.unmount();
			vi.unstubAllGlobals();
		}
	});

	it("offers its big play button until the source first plays, and hands the focus to the player", async () => {
		const view = mount(
			videoPlayer,
			{ src: SRC },
			`<root><video as="video"></video><big-play>Play</big-play><play>Play</play></root>`,
		);
		try {
			const bigPlay = view.part("big-play") as HTMLElement;
			expect(bigPlay.getAttribute("aria-hidden")).toBe("true");
			expect(bigPlay.getAttribute("tabindex")).toBe("-1");
			expect(view.state.started).toBe(false);

			// A press released off it doesn't leave the focus on it.
			const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
			bigPlay.dispatchEvent(press);
			expect(press.defaultPrevented).toBe(true);

			await view.click(bigPlay);
			expect(view.state).toMatchObject({ playing: true, started: true });
			expect(document.activeElement).toBe(view.root);
			expect(view.part("big-play")?.isConnected ?? false).toBe(false);

			await view.click(view.part("play") as HTMLElement);
			expect(view.state).toMatchObject({ playing: false, started: true });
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
		const parts = Object.keys(videoPlayer.slots).map((slot) =>
			slot === "root" ? "video-player" : `video-player-${slot}`,
		);

		expect(styled.size).toBeGreaterThan(5);
		for (const slot of styled) expect(parts, `styles.css styles ${slot}`).toContain(slot);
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
