// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { checkPattern, settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import {
	IDLE_TIMEOUT_MS,
	VideoPlayer,
	VideoPlayerCaption,
	VideoPlayerCaptionsMenu,
	VideoPlayerControls,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerPlay,
	VideoPlayerQualityMenu,
	VideoPlayerSeek,
	VideoPlayerSpeedMenu,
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
	// jsdom has no scrolling: menus scroll their highlighted item into view.
	Element.prototype.scrollIntoView = () => {};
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

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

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
		await act(async () => fireEvent.keyDown(seek(), { key: "PageUp" }));
		await act(async () => {
			fireEvent.keyUp(seek(), { key: "PageUp" });
			await settle();
		});

		expect(video.currentTime).toBe(10);
		expect(seek().getAttribute("aria-valuetext")).toBe("0:10 / 2:00");
		await checkPattern(container.querySelector("[data-slot='video-player-seek']") as HTMLElement, "slider");
	});

	it("moves the seek thumb while a key is held, and seeks once where it's let go", async () => {
		const { video, loadMetadata } = renderPlayer();
		loadMetadata(120);
		const seek = screen.getByRole("slider", { name: "Seek" });
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight" }));
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight", repeat: true }));
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight", repeat: true }));
		expect(seek.getAttribute("aria-valuetext")).toBe("0:03 / 2:00");
		expect(video.currentTime).toBe(0);

		await act(async () => {
			fireEvent.keyUp(seek, { key: "ArrowRight" });
			await settle();
		});
		expect(video.currentTime).toBe(3);
		expect(seek.getAttribute("aria-valuetext")).toBe("0:03 / 2:00");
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

const CAPTIONS = [
	{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
	{ locale: "en", label: "English", src: "https://cdn.example.com/en.vtt" },
];
const VTT = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHola <i>mundo</i>\n";

function renderFullPlayer(props: Partial<React.ComponentProps<typeof VideoPlayer>> = {}) {
	vi.stubGlobal("fetch", async () => new Response(VTT, { status: 200 }));
	const view = render(
		<VideoPlayer src={SRC} captions={CAPTIONS} {...props}>
			<VideoPlayerVideo />
			<VideoPlayerCaption />
			<VideoPlayerControls>
				<VideoPlayerPlay />
				<VideoPlayerQualityMenu />
				<VideoPlayerSpeedMenu />
				<VideoPlayerCaptionsMenu />
			</VideoPlayerControls>
		</VideoPlayer>,
	);
	const video = view.container.querySelector("video") as HTMLVideoElement;
	const timeTo = (seconds: number) =>
		act(() => {
			video.currentTime = seconds;
			video.dispatchEvent(new Event("timeupdate"));
		});
	return { ...view, video, timeTo };
}

async function press(el: HTMLElement) {
	await act(async () => {
		fireEvent.click(el);
		await settle();
	});
}

// A menu's button is named after the menu and its current choice: "Playback speed: 1x".
const menuButton = (menu: string) => screen.getByRole("button", { name: new RegExp(`^${menu}: `) });
// jsdom has no popover API: it takes the open popup for hidden.
const menuItem = (item: string) => screen.getByRole("menuitemradio", { name: item, hidden: true });

async function choose(menu: string, item: string) {
	await press(menuButton(menu));
	await press(menuItem(item));
}

describe("video player captions and menus", () => {
	it("shows the cue playing now, in the captions picked from their menu", async () => {
		const { container, timeTo } = renderFullPlayer();
		const caption = () => container.querySelector("[data-slot='video-player-caption']");

		await choose("Captions", "Español");
		timeTo(2);
		expect(caption()?.textContent).toBe("Hola mundo");

		await choose("Captions", "Off");
		expect(caption()).toBeNull();
	});

	it("changes the speed from its menu, which checks the one playing, closes, and names the new one", async () => {
		const { video } = renderFullPlayer();
		expect(menuButton("Playback speed").getAttribute("aria-label")).toBe("Playback speed: 1x");

		await press(menuButton("Playback speed"));
		expect(menuItem("Normal").getAttribute("aria-checked")).toBe("true");
		await press(menuItem("1.5x"));

		expect(video.playbackRate).toBe(1.5);
		expect(screen.queryByRole("menu", { hidden: true })).toBeNull();
		expect(menuButton("Playback speed").getAttribute("aria-label")).toBe("Playback speed: 1.5x");
		expect(menuButton("Playback speed").textContent).toBe("1.5x");
	});

	it("leaves out the quality menu with one rendition, and the captions menu without tracks", () => {
		const { container } = renderFullPlayer({ captions: [] });

		expect(container.querySelector("[data-slot='video-player-quality-menu']")).toBeNull();
		expect(container.querySelector("[data-slot='video-player-captions-menu']")).toBeNull();
		expect(container.querySelector("[data-slot='video-player-speed-menu']")).toBeTruthy();
	});

	it("plays and pauses with K once the player has focus", async () => {
		renderFullPlayer();
		const player = screen.getByRole("group", { name: "Video player" });

		await act(async () => fireEvent.keyDown(player, { key: "k" }));

		expect(player.hasAttribute("data-playing")).toBe(true);
	});

	it("hides the controls when a mouse leaves while playing, not when a finger lifts, and shows them on a move", async () => {
		renderFullPlayer();
		const player = screen.getByRole("group", { name: "Video player" });
		const leave = (pointerType: string) =>
			act(() => {
				player.dispatchEvent(new PointerEvent("pointerleave", { pointerType }));
			});
		await act(async () => fireEvent.keyDown(player, { key: "k" }));

		leave("touch");
		expect(player.hasAttribute("data-idle")).toBe(false);
		leave("mouse");
		expect(player.hasAttribute("data-idle")).toBe(true);
		act(() => {
			fireEvent.pointerMove(player);
		});
		expect(player.hasAttribute("data-idle")).toBe(false);
	});

	it("shows the controls again when the source changes, and doesn't hide them over the paused new one", async () => {
		vi.useFakeTimers();
		try {
			const view = renderFullPlayer();
			const player = screen.getByRole("group", { name: "Video player" });
			const playNext = (src: string) =>
				view.rerender(
					<VideoPlayer src={src} captions={CAPTIONS}>
						<VideoPlayerVideo />
					</VideoPlayer>,
				);
			act(() => {
				view.video.dispatchEvent(new Event("play"));
				vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
			});
			expect(player.hasAttribute("data-idle")).toBe(true);

			playNext("https://cdn.example.com/episode-2.mp4");
			expect(player.hasAttribute("data-idle")).toBe(false);

			// Moved a moment ago, while the next one played: its timer goes with it.
			act(() => {
				view.video.dispatchEvent(new Event("play"));
				vi.advanceTimersByTime(1000);
			});
			playNext("https://cdn.example.com/episode-3.mp4");
			act(() => {
				vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
			});
			expect(player.hasAttribute("data-idle")).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it("opens a menu with ArrowDown on its button, leaving the volume alone", async () => {
		const { video } = renderFullPlayer();
		const button = menuButton("Playback speed");

		await act(async () => {
			button.focus();
			fireEvent.keyDown(button, { key: "ArrowDown" });
			await settle();
		});

		expect(video.volume).toBe(1);
		expect(screen.getByRole("menu", { hidden: true })).toBeTruthy();
	});

	it("names a speed that isn't among those offered like the others", () => {
		renderFullPlayer({ playbackRates: [1.5, 2] });
		expect(menuButton("Playback speed").getAttribute("aria-label")).toBe("Playback speed: 1x");
	});

	it("shows no caption box for a cue that only clears the screen", async () => {
		const { timeTo } = renderFullPlayer();
		vi.stubGlobal("fetch", async () => new Response("WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n&nbsp;\n"));
		await choose("Captions", "Español");
		await timeTo(2);
		expect(document.querySelector("[data-slot='video-player-caption']")).toBeNull();
	});

	it("keeps Space and M working with the focus left on the seek slider, and its arrows for itself", async () => {
		const { video, loadMetadata } = renderPlayer();
		loadMetadata(120);
		const seek = screen.getByRole("slider", { name: "Seek" });
		const player = screen.getByRole("group", { name: "Video player" });

		await act(async () => {
			seek.focus();
			fireEvent.keyDown(seek, { key: " " });
			fireEvent.keyDown(seek, { key: "m" });
			fireEvent.keyDown(seek, { key: "ArrowRight" });
		});
		await act(async () => {
			fireEvent.keyUp(seek, { key: "ArrowRight" });
			await settle();
		});

		expect(player.hasAttribute("data-playing")).toBe(true);
		expect(video.muted).toBe(true);
		// The slider's own step, not the player's 10 s.
		expect(video.currentTime).toBe(1);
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
