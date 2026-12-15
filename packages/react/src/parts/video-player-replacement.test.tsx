// @vitest-environment jsdom
import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, render } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createVideoPlayerController, VideoPlayer, VideoPlayerVideo } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const videoIn = (container: HTMLElement) => container.querySelector("video") as HTMLVideoElement;

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
});
afterEach(cleanup);

it("keeps a pending unmute when render changes the root tag of the same player", async () => {
	const controller = createVideoPlayerController();
	const onMutedChange = vi.fn();
	function Page() {
		const [volume, setVolume] = useState(1);
		return (
			<VideoPlayer
				src={SRC}
				render={volume === 1 ? <div /> : <section />}
				controller={controller}
				defaultMuted
				volume={volume}
				onVolumeChange={setVolume}
				onMutedChange={onMutedChange}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
		);
	}
	const { container } = render(<Page />);
	await act(settle);
	act(() => controller.setVolume(0.4));
	await act(settle);
	const video = videoIn(container);
	expect(video.closest("section")).toBeTruthy();
	expect([video.volume, video.muted]).toEqual([0.4, false]);
	expect(onMutedChange).toHaveBeenCalledExactlyOnceWith(false, expect.anything());
});

it.each([
	"volume",
	"playbackRate",
] as const)("initializes a video replaced during a native %s change", async (setting) => {
	const controller = createVideoPlayerController();
	function Page() {
		const [volume, setVolume] = useState(0.6);
		const [speed, setSpeed] = useState(1);
		return (
			<VideoPlayer
				src={SRC}
				controller={controller}
				muted
				volume={volume}
				playbackRate={speed}
				onVolumeChange={(value) => flushSync(() => setVolume(value))}
				onPlaybackRateChange={(value) => flushSync(() => setSpeed(value))}
			>
				<VideoPlayerVideo key={`${volume}-${speed}`} />
			</VideoPlayer>
		);
	}
	const { container } = render(<Page />);
	await act(settle);
	const original = videoIn(container);
	const event = setting === "volume" ? "volumechange" : "ratechange";
	await act(async () => {
		const changed = new Promise((resolve) => original.addEventListener(event, resolve, { once: true }));
		original[setting] = setting === "volume" ? 0.4 : 1.5;
		await changed;
	});
	const replacement = videoIn(container);
	expect(replacement).not.toBe(original);
	const expected = {
		volume: setting === "volume" ? 0.4 : 0.6,
		muted: true,
		playbackRate: setting === "volume" ? 1 : 1.5,
	};
	expect(controller.getState()).toMatchObject(expected);
	const { volume, muted, playbackRate } = replacement;
	expect({ volume, muted, playbackRate }).toEqual(expected);
});

it("keeps an accepted unmute when the same player is temporarily detached", async () => {
	const controller = createVideoPlayerController();
	const onMutedChange = vi.fn();
	const container = document.body.appendChild(document.createElement("div"));
	function Page() {
		const [volume, setVolume] = useState(1);
		const handleVolumeChange = (level: number) => {
			container.remove();
			setVolume(level);
		};
		return (
			<VideoPlayer
				src={SRC}
				controller={controller}
				defaultMuted
				volume={volume}
				onVolumeChange={handleVolumeChange}
				onMutedChange={onMutedChange}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
		);
	}
	render(<Page />, { container });
	await act(settle);
	const video = videoIn(container);
	act(() => controller.setVolume(0.4));
	expect(container.isConnected).toBe(false);
	document.body.append(container);
	await act(settle);
	expect(videoIn(container)).toBe(video);
	expect([video.volume, video.muted]).toEqual([0.4, false]);
	expect(onMutedChange).toHaveBeenCalledExactlyOnceWith(false, expect.anything());
});

it.each([
	{ hasNewSource: true, isDetached: true },
	{ hasNewSource: false, isDetached: true },
	{ hasNewSource: true, isDetached: false },
	{ hasNewSource: false, isDetached: false },
])("prevents an old root from unmuting its replacement (new source: $hasNewSource, detached: $isDetached)", async ({
	hasNewSource,
	isDetached,
}) => {
	const controller = createVideoPlayerController();
	const onMutedChange = vi.fn();
	function Page() {
		const [muted, setMuted] = useState(true);
		const [key, setKey] = useState(0);
		return (
			<VideoPlayer
				key={key}
				src={hasNewSource && key > 0 ? `${SRC}?next` : SRC}
				controller={controller}
				defaultVolume={0.6}
				muted={muted}
				onMutedChange={(value) => {
					onMutedChange(value);
					setMuted(value);
				}}
				onVolumeChange={() => flushSync(() => setKey(1))}
			>
				<VideoPlayerVideo />
			</VideoPlayer>
		);
	}
	const { container } = render(<Page />);
	await act(settle);
	const original = videoIn(container);
	if (isDetached) container.remove();
	act(() => controller.setVolume(0.4));
	if (isDetached) document.body.append(container);
	await act(settle);
	const replacement = videoIn(container);
	expect(replacement).not.toBe(original);
	expect(onMutedChange).not.toHaveBeenCalled();
	expect([replacement.volume, replacement.muted]).toEqual([0.6, true]);
});
