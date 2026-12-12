"use client";

import React from "react";
// The video player as parts: `@devultur/primitives`' videoPlayer rendered in React. Put the parts together and style
// them by `data-slot` and their state attributes (`data-playing`, `data-muted`, …), or with `className` and `render`.
// Seek and volume are ui-sdk sliders bound to the player, so dragging, arrow keys and screen readers work out of the
// box.
import {
	formatTime,
	type VideoPlayerApi,
	type VideoPlayerOptions,
	type VideoPlayerState,
	videoPlayer,
} from "@devultur/primitives";
import { createParts, type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";

const PlayerApi = React.createContext<VideoPlayerApi | null>(null);

function usePlayerApi(part: string): VideoPlayerApi {
	const api = React.useContext(PlayerApi);
	if (!api) throw new Error(`<${part}> goes inside <VideoPlayer>.`);
	return api;
}

// The player's options win over the <div>'s props of the same name (`onProgress`, `onError` are media events there).
type VideoPlayerProps = VideoPlayerOptions & Omit<PartProps<"div", VideoPlayerState>, keyof VideoPlayerOptions>;

/** The player's root: holds its state, and is the element fullscreen shows. */
function VideoPlayer({
	src,
	token,
	sessionSecret,
	initialTime,
	progressInterval,
	labels,
	controller,
	onError,
	onEnded,
	onProgress,
	...props
}: VideoPlayerProps) {
	const handle = usePrimitive(videoPlayer, {
		src,
		token,
		sessionSecret,
		initialTime,
		progressInterval,
		labels,
		controller,
		onError,
		onEnded,
		onProgress,
	});
	const root = usePart(handle, "root", {}, props, "div");
	return <PlayerApi.Provider value={handle.api}>{root}</PlayerApi.Provider>;
}

const {
	Video: VideoPlayerVideo,
	Controls: VideoPlayerControls,
	Play: VideoPlayerPlay,
	Mute: VideoPlayerMute,
	Fullscreen: VideoPlayerFullscreen,
} = createParts(videoPlayer, {
	video: "video",
	controls: "div",
	play: "button",
	mute: "button",
	fullscreen: "button",
});

type TimeState = { currentTime: number; duration: number };

/** Elapsed and total time; `children` as a function of them replaces the default `1:05 / 4:30`. */
function VideoPlayerTime({ children, ...props }: PartProps<"span", TimeState>) {
	const content =
		children ?? (({ currentTime, duration }: TimeState) => `${formatTime(currentTime)} / ${formatTime(duration)}`);
	return usePart(videoPlayer, "time", {}, { ...props, children: content }, "span");
}

type SeekState = { currentTime: number; duration: number; buffered: number; label: string };

/** The seek bar: a slider over the video's length, with how much is buffered behind it. */
function VideoPlayerSeek({ children, ...props }: PartProps<"div", SeekState>) {
	const api = usePlayerApi("VideoPlayerSeek");
	const content =
		children ??
		(({ currentTime, duration, buffered, label }: SeekState) => (
			<Slider
				value={Math.min(currentTime, duration)}
				min={0}
				max={duration > 0 ? duration : 1}
				step={1}
				largeStep={10}
				disabled={!(duration > 0)}
				format={(seconds) => `${formatTime(seconds)} / ${formatTime(duration)}`}
				onValueChange={(seconds) => api.seek(seconds as number)}
			>
				<SliderControl>
					<SliderTrack>
						<span data-name="video-player-buffered" style={{ width: `${buffered}%` }} />
						<SliderIndicator />
						<SliderThumb aria-label={label} />
					</SliderTrack>
				</SliderControl>
			</Slider>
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
				onValueChange={(level) => api.setVolume(level as number)}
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

export {
	createVideoPlayerController,
	VIDEO_PLAYBACK_RATES,
	type VideoPlayerController,
	type VideoPlayerOptions,
	type VideoPlayerState,
} from "@devultur/primitives";
export {
	VideoPlayer,
	VideoPlayerControls,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerPlay,
	type VideoPlayerProps,
	VideoPlayerSeek,
	VideoPlayerTime,
	VideoPlayerVideo,
	VideoPlayerVolume,
};
