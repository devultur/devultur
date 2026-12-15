// @vitest-environment jsdom
// Volume, mute, speed and captions as controlled options: the player follows `<key>`, asks for changes with
// `on<Key>Change` and why, and keeps what the app didn't take.

import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import {
	createVideoPlayerController,
	VideoPlayer,
	VideoPlayerCaption,
	VideoPlayerCaptionsMenu,
	type VideoPlayerChangeDetails,
	VideoPlayerMute,
	VideoPlayerSpeedMenu,
	VideoPlayerVideo,
	VideoPlayerVolume,
} from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const CAPTIONS = [
	{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
	{ locale: "en", label: "English", src: "https://cdn.example.com/en.vtt" },
];
const VTT: Record<string, string> = {
	es: "WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nHola\n",
	en: "WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nHello\n",
};

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
	// jsdom has no scrolling: menus scroll their highlighted item into view.
	Element.prototype.scrollIntoView = () => {};
	vi.stubGlobal("fetch", async (url: string) => new Response(url.includes("/es.vtt") ? VTT.es : VTT.en));
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const videoIn = (container: HTMLElement) => container.querySelector("video") as HTMLVideoElement;
const captionText = () => document.querySelector("[data-slot='video-player-caption']")?.textContent ?? null;

async function press(el: HTMLElement) {
	await act(async () => {
		fireEvent.click(el);
		await settle();
	});
}

// jsdom has no popover API: it takes the open popup for hidden.
async function choose(menu: string, item: string) {
	await press(screen.getByRole("button", { name: new RegExp(`^${menu}: `) }));
	await press(screen.getByRole("menuitemradio", { name: item, hidden: true }));
}

describe("video player settings as options", () => {
	it.each(["immediate", "delayed"])("keeps a new source muted on %s volume acceptance", async (timing) => {
		const controller = createVideoPlayerController();
		const onMutedChange = vi.fn();
		function Page({ volume }: { volume: number }) {
			const [src, setSrc] = useState(SRC);
			const handleVolumeChange = (level: number) => {
				if (level === 0.4) flushSync(() => setSrc(`${SRC}?next`));
			};
			const level = timing === "immediate" && src !== SRC ? 0.4 : volume;
			const options = { src, controller, volume: level, onVolumeChange: handleVolumeChange, onMutedChange };
			return (
				<VideoPlayer {...options} defaultMuted>
					<VideoPlayerVideo />
				</VideoPlayer>
			);
		}
		const view = render(<Page volume={1} />);
		await act(settle);
		act(() => controller.setVolume(0.2));
		act(() => controller.setVolume(0.4));
		view.rerender(<Page volume={0.2} />);
		view.rerender(<Page volume={0.4} />);
		const video = videoIn(view.container);
		expect([video.src, video.volume, video.muted]).toEqual([`${SRC}?next`, 0.4, true]);
		expect(onMutedChange).not.toHaveBeenCalled();
	});

	it("unmutes when the slider's requested level is already within the app's cap", async () => {
		const controller = createVideoPlayerController();
		const onMutedChange = vi.fn();
		const { container } = render(
			<VideoPlayer
				src={SRC}
				controller={controller}
				defaultMuted
				defaultVolume={0.2}
				onVolumeChange={(value) => controller.setVolume(Math.min(value, 0.2))}
				onMutedChange={onMutedChange}
			>
				<VideoPlayerVideo />
				<VideoPlayerVolume />
			</VideoPlayer>,
		);
		await act(settle);
		const slider = screen.getByRole("slider", { name: "Volume" });
		await act(async () => fireEvent.keyDown(slider, { key: "ArrowRight" }));
		const video = videoIn(container);
		expect([video.volume, video.muted]).toEqual([0.05, false]);
		expect(onMutedChange).toHaveBeenCalledExactlyOnceWith(false, expect.objectContaining({ reason: "step-key" }));
	});

	it("keeps the agent as the source of a delayed unmute across an intermediate render", async () => {
		const agent = createAgent();
		const sources: string[] = [];
		const player = (volume: number, isBusy: boolean) => (
			<VideoPlayer
				src={SRC}
				volume={volume}
				defaultMuted
				aria-busy={isBusy}
				onVolumeChange={(_, details) => sources.push(`volume:${details.source}`)}
				onMutedChange={(_, details) => sources.push(`muted:${details.source}`)}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
		);
		const view = render(player(1, false));
		await act(settle);
		const request = agent.act({ steps: [{ ref: "Video player", action: "setVolume", args: [0.4] }] });
		await vi.waitFor(() => expect(sources).toEqual(["volume:agent"]));
		view.rerender(player(1, true));
		view.rerender(player(0.4, false));
		expect(await request).toMatchObject({ ok: true });
		expect(sources).toEqual(["volume:agent", "muted:agent"]);
	});

	it("only unmutes after the app accepts the latest requested volume", async () => {
		const controller = createVideoPlayerController();
		const onMutedChange = vi.fn();
		const player = (volume: number) => (
			<VideoPlayer src={SRC} controller={controller} volume={volume} defaultMuted onMutedChange={onMutedChange}>
				<VideoPlayerVideo />
			</VideoPlayer>
		);
		const view = render(player(1));
		await act(settle);
		const video = videoIn(view.container);
		act(() => controller.setVolume(0.2));
		act(() => controller.setVolume(0.4));
		view.rerender(player(0.2));
		await act(settle);
		expect(video.volume).toBe(0.2);
		expect(video.muted).toBe(true);
		expect(onMutedChange).not.toHaveBeenCalled();
		view.rerender(player(0.4));
		await act(settle);
		expect([video.volume, video.muted]).toEqual([0.4, false]);
		expect(onMutedChange).toHaveBeenCalledExactlyOnceWith(false, expect.objectContaining({ reason: "imperative" }));
	});

	it.each(["mute", "source", "timeout"])("discards a pending unmute after a %s change", async (reason) => {
		const controller = createVideoPlayerController();
		const player = (volume: number, src = SRC) => (
			<VideoPlayer src={src} controller={controller} volume={volume} defaultMuted>
				<VideoPlayerVideo />
			</VideoPlayer>
		);
		const view = render(player(1));
		await act(settle);
		vi.useFakeTimers();
		try {
			act(() => controller.setVolume(0.4));
			if (reason === "mute") act(() => controller.setMuted(true));
			if (reason === "timeout") act(() => vi.advanceTimersByTime(1100));
			view.rerender(player(0.4, reason === "source" ? `${SRC}?next` : SRC));
			expect(videoIn(view.container).muted).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it("follows a controlled `volume`, and asks for a new one with the slider's reason", async () => {
		const asked = vi.fn();
		function Page() {
			const [volume, setVolume] = useState(0.5);
			const handleVolumeChange = (next: number, details: VideoPlayerChangeDetails) => {
				asked(next, details.reason);
				setVolume(next);
			};
			return (
				<VideoPlayer src={SRC} volume={volume} onVolumeChange={handleVolumeChange}>
					<VideoPlayerVideo />
					<VideoPlayerVolume />
				</VideoPlayer>
			);
		}
		const { container } = render(<Page />);
		await act(settle);
		expect(videoIn(container).volume).toBe(0.5);

		const slider = screen.getByRole("slider", { name: "Volume" });
		await act(async () => fireEvent.keyDown(slider, { key: "ArrowRight" }));
		expect(asked).toHaveBeenCalledWith(0.55, "step-key");
		expect(videoIn(container).volume).toBe(0.55);
	});

	it("keeps a controlled `muted` the app didn't change", async () => {
		const onMutedChange = vi.fn();
		const { container } = render(
			<VideoPlayer src={SRC} muted={false} onMutedChange={onMutedChange}>
				<VideoPlayerVideo />
				<VideoPlayerMute />
			</VideoPlayer>,
		);
		await act(settle);

		await press(screen.getByRole("button", { name: "Mute" }));
		expect(onMutedChange).toHaveBeenCalledWith(true, expect.objectContaining({ reason: "press" }));
		expect(videoIn(container).muted).toBe(false);
		expect(screen.getByRole("button", { name: "Mute" })).toBeTruthy();
	});

	it("shows the captions `caption` names, and asks for others from the menu", async () => {
		const onCaptionChange = vi.fn();
		const view = render(
			<VideoPlayer src={SRC} captions={CAPTIONS} caption="es" onCaptionChange={onCaptionChange}>
				<VideoPlayerVideo />
				<VideoPlayerCaption />
				<VideoPlayerCaptionsMenu />
			</VideoPlayer>,
		);
		await act(settle);
		expect(captionText()).toBe("Hola");

		await choose("Captions", "Off");
		expect(onCaptionChange).toHaveBeenCalledWith(null, expect.objectContaining({ reason: "item-press" }));
		expect(captionText()).toBe("Hola");

		view.rerender(
			<VideoPlayer src={SRC} captions={CAPTIONS} caption="en" onCaptionChange={onCaptionChange}>
				<VideoPlayerVideo />
				<VideoPlayerCaption />
				<VideoPlayerCaptionsMenu />
			</VideoPlayer>,
		);
		await act(settle);
		expect(captionText()).toBe("Hello");
	});

	it("switches a controlled `caption` along with its tracks, without asking to turn captions off", async () => {
		const onCaptionChange = vi.fn();
		const player = (tracks: typeof CAPTIONS, caption: string) => (
			<VideoPlayer src={SRC} captions={tracks} caption={caption} onCaptionChange={onCaptionChange}>
				<VideoPlayerVideo />
				<VideoPlayerCaption />
			</VideoPlayer>
		);
		const view = render(player(CAPTIONS.slice(1), "en"));
		await act(settle);
		expect(captionText()).toBe("Hello");

		view.rerender(player(CAPTIONS.slice(0, 1), "es"));
		await act(settle);
		expect(onCaptionChange).not.toHaveBeenCalled();
		expect(captionText()).toBe("Hola");
	});

	it("tells a speed picked from the menu as an item press, and plays at it", async () => {
		const onPlaybackRateChange = vi.fn();
		const { container } = render(
			<VideoPlayer src={SRC} onPlaybackRateChange={onPlaybackRateChange}>
				<VideoPlayerVideo />
				<VideoPlayerSpeedMenu />
			</VideoPlayer>,
		);
		await act(settle);

		await choose("Playback speed", "1.5x");
		expect(onPlaybackRateChange).toHaveBeenCalledWith(1.5, expect.objectContaining({ reason: "item-press" }));
		expect(videoIn(container).playbackRate).toBe(1.5);
	});

	it("starts muted with a muted <video>, as a muted autoplay needs", async () => {
		const { container } = render(
			<VideoPlayer src={SRC}>
				<VideoPlayerVideo muted autoPlay />
				<VideoPlayerMute />
			</VideoPlayer>,
		);
		await act(settle);

		expect(videoIn(container).muted).toBe(true);
		expect(screen.getByRole("button", { name: "Unmute" })).toBeTruthy();
	});
});
