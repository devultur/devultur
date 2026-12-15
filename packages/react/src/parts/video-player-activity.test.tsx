// @vitest-environment jsdom
import { Activity, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createVideoPlayerController, VideoPlayer, VideoPlayerMute, VideoPlayerVideo } from "./video-player";

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

function mountActivity(isControlled: boolean, shouldCancel = false, callbackMs = 0, shouldCap = false) {
	const controller = createVideoPlayerController();
	const onMutedChange = vi.fn();
	let show: () => void;
	function Page({ source }: { source: string }) {
		const [isVisible, setVisible] = useState(true);
		const [volume, setVolume] = useState(0.6);
		show = () => setVisible(true);
		return (
			<Activity mode={isVisible ? "visible" : "hidden"}>
				<VideoPlayer
					src={source}
					controller={controller}
					defaultMuted
					defaultVolume={isControlled ? undefined : 0.6}
					volume={isControlled ? volume : undefined}
					onVolumeChange={(level, details) => {
						if (shouldCancel) details.cancel();
						if (shouldCap && level <= 0.2) return;
						flushSync(() => {
							if (isControlled && !shouldCancel) setVolume(level);
							setVisible(false);
						});
						if (callbackMs) vi.advanceTimersByTime(callbackMs);
						if (shouldCap) controller.setVolume(0.2);
					}}
					onMutedChange={onMutedChange}
				>
					<VideoPlayerVideo />
				</VideoPlayer>
			</Activity>
		);
	}
	const view = render(<Page source="/first.mp4" />);
	const video = () => view.container.querySelector("video")!;
	return {
		controller,
		onMutedChange,
		video,
		reveal: () => act(() => show()),
		replaceSource: () => view.rerender(<Page source="/next.mp4" />),
	};
}

it.each([
	"reveal",
	"timeout",
	"source",
	"later request",
])("keeps a capped request silent while hidden (%s)", async (scenario) => {
	const player = mountActivity(false, false, 0, scenario !== "later request");
	await act(settle);
	vi.useFakeTimers();
	act(() => {
		player.controller.setVolume(0.4);
		if (scenario === "later request") player.controller.setVolume(0.2);
	});
	expect(player.onMutedChange).not.toHaveBeenCalled();
	if (scenario === "timeout") act(() => vi.advanceTimersByTime(1100));
	if (scenario === "source") player.replaceSource();
	player.reveal();
	await act(async () => {
		await Promise.resolve();
	});
	const shouldUnmute = scenario === "reveal" || scenario === "later request";
	expect([player.video().volume, player.video().muted]).toEqual([0.2, !shouldUnmute]);
	expect(player.onMutedChange.mock.calls.map(([next]) => next)).toEqual(shouldUnmute ? [false] : []);
});

it.each([true, false])("counts the volume callback against the deadline (controlled: %s)", async (isControlled) => {
	const player = mountActivity(isControlled, false, 350);
	await act(settle);
	vi.useFakeTimers();
	act(() => player.controller.setVolume(0.4));
	act(() => vi.advanceTimersByTime(750));
	player.reveal();
	await act(async () => {
		await Promise.resolve();
	});
	expect(player.video().volume).toBe(0.4);
	expect(player.video().muted).toBe(true);
	expect(player.onMutedChange).not.toHaveBeenCalled();
});

function mountZeroVolume(isControlled: boolean, shouldCancel = false) {
	const controller = createVideoPlayerController();
	const onVolumeChange = vi.fn();
	let reveal: () => void;
	function Page({ source }: { source: string }) {
		const [isVisible, setVisible] = useState(true);
		const [muted, setMuted] = useState(true);
		reveal = () => setVisible(true);
		return (
			<Activity mode={isVisible ? "visible" : "hidden"}>
				<VideoPlayer
					src={source}
					controller={controller}
					defaultMuted={isControlled ? undefined : true}
					muted={isControlled ? muted : undefined}
					defaultVolume={0.6}
					onVolumeChange={onVolumeChange}
					onMutedChange={(next, details) => {
						if (shouldCancel) details.cancel();
						flushSync(() => {
							if (isControlled && !shouldCancel) setMuted(next);
							setVisible(false);
						});
					}}
				>
					<VideoPlayerVideo />
					<VideoPlayerMute />
				</VideoPlayer>
			</Activity>
		);
	}
	const view = render(<Page source="/first.mp4" />);
	act(() => controller.setVolume(0));
	onVolumeChange.mockClear();
	return {
		controller,
		onVolumeChange,
		button: view.container.querySelector("button")!,
		video: view.container.querySelector("video")!,
		show: () => act(() => reveal()),
		replace: () => view.rerender(<Page key="other" source="/first.mp4" />),
		changeSource: () => view.rerender(<Page source="/other.mp4" />),
	};
}

it.each([
	true,
	false,
])("restores the last audible level exactly once after unmute (controlled: %s)", async (isControlled) => {
	const player = mountZeroVolume(isControlled);
	await act(settle);
	fireEvent.click(player.button);
	expect(player.onVolumeChange).not.toHaveBeenCalled();
	player.show();
	await act(settle);
	expect([player.video.volume, player.video.muted, player.button.getAttribute("aria-label")]).toEqual([
		0.6,
		false,
		"Mute",
	]);
	expect(player.onVolumeChange).toHaveBeenCalledExactlyOnceWith(0.6, expect.objectContaining({ reason: "press" }));
});

it.each(["cancel", "source", "replace", "timeout", "supersede"])("does not restore volume after %s", async (reason) => {
	const player = mountZeroVolume(true, reason === "cancel");
	await act(settle);
	vi.useFakeTimers();
	fireEvent.click(player.button);
	if (reason === "source") player.changeSource();
	if (reason === "replace") player.replace();
	if (reason === "timeout") act(() => vi.advanceTimersByTime(1100));
	if (reason === "supersede") act(() => player.controller.setVolume(0));
	player.show();
	await act(async () => {
		await Promise.resolve();
	});
	expect(player.onVolumeChange).not.toHaveBeenCalled();
});

it.each([true, false])("resumes a pending unmute on the same Activity (controlled: %s)", async (isControlled) => {
	const player = mountActivity(isControlled);
	await act(settle);
	const original = player.video();
	act(() => player.controller.setVolume(0.4));
	expect(player.onMutedChange).not.toHaveBeenCalled();
	player.reveal();
	await act(settle);
	expect(player.video()).toBe(original);
	expect([original.volume, original.muted]).toEqual([0.4, false]);
	expect(player.onMutedChange).toHaveBeenCalledExactlyOnceWith(
		false,
		expect.objectContaining({ reason: "imperative" }),
	);
});

it.each([
	"cancel",
	"timeout",
	"source",
	"explicit mute",
	"elapsed deadline",
])("keeps an Activity muted after %s", async (reason) => {
	const player = mountActivity(reason !== "elapsed deadline", reason === "cancel");
	await act(settle);
	vi.useFakeTimers();
	act(() => player.controller.setVolume(0.4));
	if (reason === "timeout") act(() => vi.advanceTimersByTime(1100));
	if (reason === "elapsed deadline") vi.setSystemTime(Date.now() + 1100);
	if (reason === "explicit mute") act(() => player.controller.setMuted(true));
	if (reason === "source") player.replaceSource();
	player.reveal();
	await act(async () => {
		await Promise.resolve();
	});
	vi.useRealTimers();
	await act(settle);
	expect(player.video().muted).toBe(true);
	expect(player.onMutedChange).not.toHaveBeenCalled();
});
