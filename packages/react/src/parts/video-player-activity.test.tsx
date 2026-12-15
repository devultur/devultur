// @vitest-environment jsdom
import { Activity, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, render } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createVideoPlayerController, VideoPlayer, VideoPlayerVideo } from "./video-player";

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

function mountActivity(isControlled: boolean, shouldCancel = false) {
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
						flushSync(() => {
							if (isControlled && !shouldCancel) setVolume(level);
							setVisible(false);
						});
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
