// What the video player primitive takes and keeps.
import type { QualityLevel, VideoPlayerError } from "../types";
import { resolveVideoPlayerLabels, type VideoPlayerLabels } from "../video-player-labels";
import type { VideoPlayerController } from "./video-player";

/** The speeds `setPlaybackRate` takes. */
export const VIDEO_PLAYBACK_RATES: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2];

export interface VideoPlayerOptions {
	/** HLS playlist (`.m3u8`) or a file the browser plays itself. */
	src?: string;
	/** Viewer token, sent as a bearer on HLS requests (private media). */
	token?: string;
	/** Session secret sent with the token when the token is session-bound. */
	sessionSecret?: string;
	/** Where playback starts, in seconds, once the metadata loads: once per source. */
	initialTime?: number;
	/** Minimum milliseconds between `onProgress` calls. */
	progressInterval?: number;
	labels?: Partial<VideoPlayerLabels>;
	/** Drives the player from outside its parts: `createVideoPlayerController()`. */
	controller?: VideoPlayerController;
	onError?: (error: VideoPlayerError) => void;
	onEnded?: () => void;
	onProgress?: (currentTime: number, percent: number) => void;
}

export interface VideoPlayerState {
	playing: boolean;
	/** Seconds. */
	currentTime: number;
	/** Seconds; 0 until the metadata loads. */
	duration: number;
	/** How much is buffered ahead, 0–100. */
	buffered: number;
	/** 0–1. */
	volume: number;
	muted: boolean;
	playbackRate: number;
	fullscreen: boolean;
	/** Renditions of an HLS source, once its playlist is parsed. */
	qualities: QualityLevel[];
	/** Index in `qualities`, or -1 for automatic. */
	quality: number;
	/**
	 * The last playlist or segment error. A fatal one stays until the source loads again (another source, or new
	 * credentials); a lesser one until frames play again or new credentials arrive.
	 */
	error: VideoPlayerError | null;
	labels: VideoPlayerLabels;
}

export const initialState = (options: VideoPlayerOptions): VideoPlayerState => ({
	playing: false,
	currentTime: 0,
	duration: 0,
	buffered: 0,
	volume: 1,
	muted: false,
	playbackRate: 1,
	fullscreen: false,
	qualities: [],
	quality: -1,
	error: null,
	labels: resolveVideoPlayerLabels(options.labels),
});
