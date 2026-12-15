// What the video player primitive takes and keeps.
import type { ChangeDetails, ChangeOptions } from "@ui-sdk/core";
import type { StoryboardCue } from "../storyboard";
import type { CaptionTrack, QualityLevel, VideoPlayerError } from "../types";
import { resolveVideoPlayerLabels, type VideoPlayerLabels } from "../video-player-labels";
import type { VttCue } from "../vtt-parser";
import type { VideoPlayerController } from "./video-player";

/** The speeds offered when `playbackRates` isn't set. */
export const VIDEO_PLAYBACK_RATES: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2];

/**
 * Why the volume, mute, speed or captions changed, in their `on<Key>Change`:
 * - `press`: the mute button;
 * - `item-press`: an item of the speed or captions menu;
 * - `shortcut`: a key on the player (M, C, Up and Down);
 * - `drag`, `track-press`, `step-key`, `accessibility-adjust`: the volume slider (`reset` and `restore` too, as any
 *   ui-sdk slider reports them);
 * - `imperative`: a call to the api, from a controller or an agent;
 * - `media`: the media itself, like the browser's own controls, a caption file that failed, or a track no longer offered.
 */
export type VideoPlayerChangeReason =
	| "press"
	| "item-press"
	| "shortcut"
	| "drag"
	| "track-press"
	| "step-key"
	| "accessibility-adjust"
	| "reset"
	| "restore"
	| "imperative"
	| "media";
export type VideoPlayerChangeDetails = ChangeDetails<VideoPlayerChangeReason>;
/** Why the api changes a setting: `imperative` unless a part says otherwise. */
export type VideoPlayerChangeOptions = ChangeOptions<VideoPlayerChangeReason>;

/** A volume the element takes: 0–1. */
export const clampVolume = (volume: number) => Math.max(0, Math.min(1, volume));

/** The details a setting's change reports: `imperative` unless the caller says why. */
export const detailsOf = ({ reason = "imperative", event }: VideoPlayerChangeOptions = {}) => ({ reason, event });

export interface VideoPlayerOptions {
	/** HLS playlist (`.m3u8`) or a file the browser plays itself. */
	src?: string;
	/** Viewer token, sent as a bearer on HLS requests and as `?token=` on caption files (private media). */
	token?: string;
	/** Session secret sent with the token when the token is session-bound. */
	sessionSecret?: string;
	/** Where playback starts, in seconds, once the metadata loads: once per source. */
	initialTime?: number;
	/** Minimum milliseconds between `onProgress` calls. */
	progressInterval?: number;
	/** Caption tracks, by locale. Their WebVTT files load when chosen. */
	captions?: CaptionTrack[];
	/** The locale whose captions show, or null for none: the player follows it, and asks for another with `onCaptionChange`. */
	caption?: string | null;
	/** The locale whose captions show from the start, as soon as its track is offered; captions also turn back on to it. */
	defaultCaption?: string;
	onCaptionChange?: (caption: string | null, details: VideoPlayerChangeDetails) => void;
	/** The speeds offered. Default: `VIDEO_PLAYBACK_RATES`. */
	playbackRates?: number[];
	/** 0–1: the player follows it, and asks for another with `onVolumeChange`. */
	volume?: number;
	/** The volume from the start. Default 1. */
	defaultVolume?: number;
	onVolumeChange?: (volume: number, details: VideoPlayerChangeDetails) => void;
	/** Whether it's muted: the player follows it, and asks for another with `onMutedChange`. */
	muted?: boolean;
	/** Muted from the start, as a muted autoplay needs. Default false, or the `<video>`'s own `muted`. */
	defaultMuted?: boolean;
	onMutedChange?: (muted: boolean, details: VideoPlayerChangeDetails) => void;
	/** The speed: the player follows it, and asks for another with `onPlaybackRateChange`. */
	playbackRate?: number;
	/** The speed from the start. Default 1. */
	defaultPlaybackRate?: number;
	onPlaybackRateChange?: (rate: number, details: VideoPlayerChangeDetails) => void;
	/**
	 * Storyboard WebVTT URL (`buildStoryboardUrl` from `@devultur/core`): the seek bar previews the frame under the
	 * pointer. `token` is added for private media.
	 */
	storyboard?: string;
	/**
	 * Playback quality metrics (startup time, rebuffering, errors, bitrate, watch time), sent to the delivery host in
	 * small batched beacons. No cookies and no personal data: a random id per view. On for Devultur delivery URLs;
	 * `false` turns them off.
	 */
	metrics?: boolean;
	labels?: Partial<VideoPlayerLabels>;
	/** Drives the player from outside its parts: `createVideoPlayerController()`. */
	controller?: VideoPlayerController;
	onError?: (error: VideoPlayerError) => void;
	onEnded?: () => void;
	onProgress?: (currentTime: number, percent: number) => void;
}

export interface VideoPlayerState {
	playing: boolean;
	/** The source has played: false until its first play, and again for each source the player loads anew. */
	started: boolean;
	/** Seconds. */
	currentTime: number;
	/** Where the seek bar is dragged to, in seconds, until the drag ends: the bar and the time show it. */
	scrub: number | null;
	/** Seconds; 0 until the metadata loads. */
	duration: number;
	/** How much is buffered ahead, 0–100. */
	buffered: number;
	/** 0–1. */
	volume: number;
	muted: boolean;
	playbackRate: number;
	/** The speeds offered. */
	rates: number[];
	fullscreen: boolean;
	/** Renditions of an HLS source, once its playlist is parsed. */
	qualities: QualityLevel[];
	/** Index in `qualities`, or -1 for automatic. */
	quality: number;
	/** The caption tracks offered. */
	captions: CaptionTrack[];
	/** The locale whose captions show, or null. */
	caption: string | null;
	/** The cues of the captions showing, once their file loads. */
	cues: VttCue[];
	/** While playing, nothing moved for a while: the controls can hide. */
	idle: boolean;
	/** The storyboard's frames, once it loads. */
	storyboard: StoryboardCue[];
	/** The time under the pointer on the seek bar, while it's there and there's a storyboard. */
	preview: number | null;
	/**
	 * The last playlist or segment error. A fatal one stays until the source loads again (another source, or new
	 * credentials); a lesser one until frames play again or new credentials arrive. Not `error`: ui-sdk's agent bridge
	 * takes that key for the last action's, and every action would fail while a playback error stays.
	 */
	playbackError: VideoPlayerError | null;
	labels: VideoPlayerLabels;
}

export const initialState = (options: VideoPlayerOptions): VideoPlayerState => ({
	playing: false,
	started: false,
	currentTime: 0,
	scrub: null,
	duration: 0,
	buffered: 0,
	volume: clampVolume(options.volume ?? options.defaultVolume ?? 1),
	muted: options.muted ?? options.defaultMuted ?? false,
	playbackRate: options.playbackRate ?? options.defaultPlaybackRate ?? 1,
	rates: [...(options.playbackRates ?? VIDEO_PLAYBACK_RATES)],
	fullscreen: false,
	qualities: [],
	quality: -1,
	// The same input object can belong to two players with separate file caches.
	captions: options.captions?.map((track) => ({ ...track })) ?? [],
	caption: options.caption ?? null,
	cues: [],
	idle: false,
	storyboard: [],
	preview: null,
	playbackError: null,
	labels: resolveVideoPlayerLabels(options.labels),
});

/** Muted, or at volume 0: either way the viewer hears nothing, and the mute button says so. */
export const isSilent = (state: VideoPlayerState) => state.muted || state.volume === 0;
