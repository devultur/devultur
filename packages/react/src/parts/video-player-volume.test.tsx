// @vitest-environment jsdom
import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import {
	createVideoPlayerController,
	VideoPlayer,
	type VideoPlayerChangeDetails,
	VideoPlayerVideo,
	VideoPlayerVolume,
} from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const videoIn = (container: HTMLElement) => container.querySelector("video") as HTMLVideoElement;

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
});

afterEach(cleanup);

describe("video player volume", () => {
	it.each([
		"same render",
		"later render",
		"new source",
		"new root",
	])("scopes pending unmute to the player and source across video replacement (%s)", async (scenario) => {
		const controller = createVideoPlayerController();
		const onMutedChange = vi.fn();
		const player = (key: number, volume: number) => {
			const src = key > 0 && scenario === "new source" ? `${SRC}?next` : SRC;
			const rootKey = scenario === "new root" ? key : 0;
			return (
				<VideoPlayer
					key={rootKey}
					src={src}
					controller={controller}
					defaultMuted
					volume={volume}
					onMutedChange={onMutedChange}
				>
					<VideoPlayerVideo key={key} />
				</VideoPlayer>
			);
		};
		const view = render(player(0, 1));
		await act(settle);
		const original = videoIn(view.container);
		act(() => controller.setVolume(0.4));
		if (scenario === "later render") view.rerender(player(1, 1));
		view.rerender(player(1, 0.4));
		await act(settle);
		const replacement = videoIn(view.container);
		const shouldUnmute = scenario === "same render" || scenario === "later render";
		expect(replacement).not.toBe(original);
		expect(original.muted).toBe(true);
		expect([replacement.volume, replacement.muted]).toEqual([0.4, !shouldUnmute]);
		expect(onMutedChange.mock.calls.map(([muted]) => muted)).toEqual(shouldUnmute ? [false] : []);
	});

	it("gives native volume and speed changes independent deadlines", async () => {
		const onPlaybackRateChange = vi.fn();
		const onVolumeChange = vi.fn();
		const { container } = render(
			<VideoPlayer
				src={SRC}
				volume={1}
				playbackRate={1}
				onVolumeChange={onVolumeChange}
				onPlaybackRateChange={onPlaybackRateChange}
			>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await act(settle);
		const video = videoIn(container);
		vi.useFakeTimers();
		try {
			video.playbackRate = 1.5;
			act(() => vi.advanceTimersByTime(500));
			video.volume = 0.3;
			act(() => vi.advanceTimersByTime(500));
			expect([video.playbackRate, video.volume]).toEqual([1, 0.3]);
			act(() => vi.advanceTimersByTime(500));
			expect(video.volume).toBe(1);
			expect(onPlaybackRateChange).toHaveBeenCalledTimes(1);
			expect(onVolumeChange).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps the down arrow silent when a callback caps the requested volume", async () => {
		const controller = createVideoPlayerController();
		const onMutedChange = vi.fn();
		const { container } = render(
			<VideoPlayer
				src={SRC}
				controller={controller}
				defaultMuted
				defaultVolume={0.35}
				onVolumeChange={(level) => controller.setVolume(Math.min(level, 0.2))}
				onMutedChange={onMutedChange}
			>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await act(settle);
		const video = videoIn(container);
		fireEvent.keyDown(video, { key: "ArrowDown" });
		expect([video.volume, video.muted]).toEqual([0.2, true]);
		expect(onMutedChange).not.toHaveBeenCalled();
	});

	it("keeps a pending unmute through a native rate change without repeating an earlier volume request", async () => {
		const controller = createVideoPlayerController();
		const onVolumeChange = vi.fn();
		const player = (volume: number) => (
			<VideoPlayer src={SRC} controller={controller} volume={volume} defaultMuted onVolumeChange={onVolumeChange}>
				<VideoPlayerVideo />
			</VideoPlayer>
		);
		const view = render(player(1));
		await act(settle);
		const video = videoIn(view.container);
		video.volume = 0.3;
		await vi.waitFor(() => expect(onVolumeChange).toHaveBeenCalledTimes(1));
		act(() => controller.setVolume(0.4));
		await act(async () => {
			video.playbackRate = 1.5;
			await new Promise((resolve) => video.addEventListener("ratechange", resolve, { once: true }));
		});
		view.rerender(player(0.4));
		expect([video.muted, video.volume, video.playbackRate]).toEqual([false, 0.4, 1.5]);
		expect(onVolumeChange.mock.calls.map(([level]) => level)).toEqual([0.3, 0.4]);
	});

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
});
