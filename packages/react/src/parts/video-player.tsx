"use client";
import { useLayoutEffect, useState } from "react";

// The video player as parts: `@devultur/primitives`' videoPlayer rendered in React. Without children, the root lays the
// parts out itself; put them together yourself to change that, and style them by `data-slot` and their state
// attributes (`data-playing`, `data-idle`, …), or with `className` and `render`.
// Seek and volume are ui-sdk sliders and the menus ui-sdk menus, bound to the player, so dragging, arrow keys and
// screen readers work out of the box. Volume, mute, speed and captions take `<key>`, `default<Key>` and
// `on<Key>Change`, like any ui-sdk component's controlled state.

import { memo } from "react";
import {
	formatTime,
	type ScrubGesture,
	type VideoPlayerOptions,
	type VideoPlayerSeekPreviewState,
	type VideoPlayerSeekState,
	type VideoPlayerState,
	videoPlayer,
} from "@devultur/primitives";
import { isRTL } from "@ui-sdk/core";
import { stepBy, stepFromKey } from "@ui-sdk/core/number";
import { createParts, type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { PlayerApi, usePlayerApi } from "./player-context";
import { ExpandIcon, MutedIcon, PauseIcon, PlayIcon, ShrinkIcon, VolumeIcon } from "./video-player-icons";
import { VideoPlayerCaptionsMenu, VideoPlayerQualityMenu, VideoPlayerSpeedMenu } from "./video-player-menus";

// The player's options win over the <div>'s props of the same name (`onProgress`, `onError`, `onVolumeChange` are media
// events there).
type VideoPlayerProps = VideoPlayerOptions & Omit<PartProps<"div", VideoPlayerState>, keyof VideoPlayerOptions>;

/**
 * The player's root: holds its state, and is the element fullscreen shows. Without children it's the whole player, its
 * parts laid out with icons and a big play button before the video starts; children put your own layout in its place.
 */
function VideoPlayer({
	src,
	token,
	sessionSecret,
	initialTime,
	progressInterval,
	captions,
	caption,
	defaultCaption,
	onCaptionChange,
	playbackRates,
	volume,
	defaultVolume,
	onVolumeChange,
	muted,
	defaultMuted,
	onMutedChange,
	playbackRate,
	defaultPlaybackRate,
	onPlaybackRateChange,
	storyboard,
	metrics,
	labels,
	controller,
	onError,
	onEnded,
	onProgress,
	children,
	...props
}: VideoPlayerProps) {
	const handle = usePrimitive(videoPlayer, {
		src,
		token,
		sessionSecret,
		initialTime,
		progressInterval,
		captions,
		caption,
		defaultCaption,
		onCaptionChange,
		playbackRates,
		volume,
		defaultVolume,
		onVolumeChange,
		muted,
		defaultMuted,
		onMutedChange,
		playbackRate,
		defaultPlaybackRate,
		onPlaybackRateChange,
		storyboard,
		metrics,
		labels,
		controller,
		onError,
		onEnded,
		onProgress,
	});
	const content = children ?? <DefaultLayout />;
	const root = usePart(handle, "root", {}, { ...props, children: content }, "div");
	return <PlayerApi.Provider value={handle.api}>{root}</PlayerApi.Provider>;
}

const { Video: VideoPlayerVideo, Controls: VideoPlayerControls } = createParts(videoPlayer, {
	video: "video",
	controls: "div",
});

// The buttons are named for screen readers from `labels`, so an icon is all they show; `children` replace it.

/** Plays or pauses: a play or pause icon. */
function VideoPlayerPlay({ children, ...props }: PartProps<"button", { playing: boolean }>) {
	const content = children ?? (({ playing }: { playing: boolean }) => (playing ? <PauseIcon /> : <PlayIcon />));
	return usePart(videoPlayer, "play", {}, { ...props, children: content }, "button");
}

/**
 * A wide play button over the video, rendered until the source first plays. It's for the pointer: out of the tab
 * order and hidden from screen readers, which use `VideoPlayerPlay`; a press hands the focus to the player.
 */
function VideoPlayerBigPlay({ children, ...props }: PartProps<"button">) {
	return usePart(videoPlayer, "big-play", {}, { ...props, children: children ?? <PlayIcon /> }, "button");
}

/** Mutes or unmutes: a speaker icon, crossed out while silent. */
function VideoPlayerMute({ children, ...props }: PartProps<"button", { muted: boolean }>) {
	const content = children ?? (({ muted }: { muted: boolean }) => (muted ? <MutedIcon /> : <VolumeIcon />));
	return usePart(videoPlayer, "mute", {}, { ...props, children: content }, "button");
}

/** Enters or leaves fullscreen: an expand or shrink icon. */
function VideoPlayerFullscreen({ children, ...props }: PartProps<"button", { fullscreen: boolean }>) {
	const content =
		children ?? (({ fullscreen }: { fullscreen: boolean }) => (fullscreen ? <ShrinkIcon /> : <ExpandIcon />));
	return usePart(videoPlayer, "fullscreen", {}, { ...props, children: content }, "button");
}

/** The cue showing now, as plain text; rendered only while one is. `children` as a function of `{ text }` replaces it. */
function VideoPlayerCaption({ children, ...props }: PartProps<"div", { text: string }>) {
	const content = children ?? (({ text }: { text: string }) => text);
	return usePart(videoPlayer, "caption", {}, { ...props, children: content }, "div");
}

type TimeState = { currentTime: number; duration: number };

/** Elapsed and total time; `children` as a function of them replaces the default `1:05 / 4:30`. */
function VideoPlayerTime({ children, ...props }: PartProps<"span", TimeState>) {
	const content =
		children ?? (({ currentTime, duration }: TimeState) => `${formatTime(currentTime)} / ${formatTime(duration)}`);
	return usePart(videoPlayer, "time", {}, { ...props, children: content }, "span");
}

/**
 * The storyboard frame under the pointer on the seek bar, with its time; rendered only while the pointer is there and
 * the player has a `storyboard`. The frame and its place come as CSS variables (`--dvltr-preview-*`) that styles.css
 * draws; `children` as a function of `{ time, fraction, frame, started }` replaces the time.
 */
function VideoPlayerSeekPreview({ children, ...props }: PartProps<"div", VideoPlayerSeekPreviewState>) {
	const content = children ?? (({ time }: VideoPlayerSeekPreviewState) => formatTime(time));
	return usePart(videoPlayer, "seek-preview", {}, { ...props, children: content }, "div");
}

// Gestures that move the bar until they end, by what moves it: the player seeks once they do. A screen reader's
// adjustment or a call, like an agent's, is no gesture, so it seeks at once.
const SCRUBS: Partial<Record<string, ScrubGesture["input"]>> = {
	drag: "pointer",
	"track-press": "pointer",
	"step-key": "key",
};

// The pointer by its id, so another finger coming up doesn't end the drag; the key, so another key coming up doesn't.
function scrubGesture(input: ScrubGesture["input"], event: Event | undefined): ScrubGesture {
	if (input === "key") return { input, key: (event as KeyboardEvent | undefined)?.key };
	return { input, pointerId: event && "pointerId" in event ? (event as PointerEvent).pointerId : undefined };
}

/**
 * The seek bar: a slider over the video's length, with how much is buffered behind it and a storyboard preview. A drag,
 * or a held arrow key, moves the thumb and the time, and the video seeks where it's let go, not on every move.
 */
function VideoPlayerSeek({ children, ...props }: PartProps<"div", VideoPlayerSeekState>) {
	const api = usePlayerApi("VideoPlayerSeek");
	const content =
		children ??
		(({ currentTime, scrub, duration, buffered, label }: VideoPlayerSeekState) => (
			<>
				<Slider
					value={Math.min(scrub ?? currentTime, duration)}
					min={0}
					max={duration > 0 ? duration : 1}
					step={1}
					largeStep={10}
					disabled={!(duration > 0)}
					format={(seconds) => `${formatTime(seconds)} / ${formatTime(duration)}`}
					onValueChange={(seconds, { reason, event }) => {
						const input = SCRUBS[reason];
						if (!input) return api.seek(seconds as number);
						const control =
							(event?.target as Element | null)?.closest<HTMLElement>('[data-slot="slider-control"]') ?? undefined;
						api.internal.scrub(seconds as number, scrubGesture(input, event), control);
					}}
				>
					<SliderControl
						ref={api.internal.watchSeek}
						onKeyDownCapture={(event) => {
							// A key can follow pointerup in the same turn, before React hands
							// the new value to the slider. Step from the player's live time.
							const state = api.getState();
							const from = state.scrub ?? state.currentTime;
							if (event.defaultPrevented || from === (scrub ?? currentTime) || !(state.duration > 0)) return;
							const move = stepFromKey(event.nativeEvent, { dir: isRTL(event.currentTarget) ? "rtl" : "ltr" });
							if (!move) return;
							event.preventDefault();
							event.stopPropagation();
							const next = stepBy(from, move, { min: 0, max: state.duration, step: 1, largeStep: 10 });
							if (next !== from) api.internal.scrub(next, { input: "key", key: event.key }, event.currentTarget);
						}}
						onPointerDown={(event) => {
							if (event.defaultPrevented || !(duration > 0) || event.button !== 0) return;
							// One owner for pointer input. The SDK still handles keys and accessibility adjustments.
							event.preventDefault();
							api.internal.beginScrub(event.nativeEvent, event.currentTarget, scrub ?? currentTime);
						}}
					>
						<SliderTrack>
							<span data-name="video-player-buffered" style={{ width: `${buffered}%` }} />
							<SliderIndicator />
							<SliderThumb aria-label={label} />
						</SliderTrack>
					</SliderControl>
				</Slider>
				<VideoPlayerSeekPreview />
			</>
		));
	return usePart(videoPlayer, "seek", {}, { ...props, children: content }, "div");
}

type VolumeState = { volume: number; muted: boolean; label: string };

/** The volume slider, 0–100%; at 0 the mute button reads as muted, and unmuting brings the volume back. */
function VideoPlayerVolume({ children, ...props }: PartProps<"div", VolumeState>) {
	const api = usePlayerApi("VideoPlayerVolume");
	const content =
		children ??
		(({ volume, muted, label }: VolumeState) => (
			<Slider
				value={muted ? 0 : volume}
				min={0}
				max={1}
				step={0.05}
				format={{ style: "percent" }}
				onValueChange={(level, { reason, event }) => api.setVolume(level as number, { reason, event })}
			>
				<SliderControl>
					<SliderTrack>
						<SliderIndicator />
						<SliderThumb aria-label={label} />
					</SliderTrack>
				</SliderControl>
			</Slider>
		));
	return usePart(videoPlayer, "volume", {}, { ...props, children: content }, "div");
}

// The whole player, as a childless root shows it. Memoized without props: the parts follow the player's state themselves.
const DefaultLayout = memo(function DefaultLayout() {
	return (
		<>
			<VideoPlayerVideo />
			<VideoPlayerCaption />
			<VideoPlayerBigPlay />
			<VideoPlayerControls>
				<VideoPlayerSeek />
				<VideoPlayerPlay />
				<VideoPlayerTime />
				<VideoPlayerMute />
				<VideoPlayerVolume />
				<span data-name="video-player-spacer" />
				<VideoPlayerQualityMenu />
				<VideoPlayerSpeedMenu />
				<VideoPlayerCaptionsMenu />
				<VideoPlayerFullscreen />
			</VideoPlayerControls>
		</>
	);
});

export {
	createVideoPlayerController,
	IDLE_TIMEOUT_MS,
	VIDEO_PLAYBACK_RATES,
	type VideoPlayerChangeDetails,
	type VideoPlayerChangeOptions,
	type VideoPlayerChangeReason,
	type VideoPlayerController,
	type VideoPlayerOptions,
	type VideoPlayerState,
} from "@devultur/primitives";
export {
	VideoPlayer,
	VideoPlayerBigPlay,
	VideoPlayerCaption,
	VideoPlayerCaptionsMenu,
	VideoPlayerControls,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerPlay,
	type VideoPlayerProps,
	VideoPlayerQualityMenu,
	VideoPlayerSeek,
	VideoPlayerSeekPreview,
	VideoPlayerSpeedMenu,
	VideoPlayerTime,
	VideoPlayerVideo,
	VideoPlayerVolume,
};
