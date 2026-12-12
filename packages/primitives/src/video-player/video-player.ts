// The video player as a primitive: its state mirrors the <video> element, its api drives it, and each slot is a part
// an adapter renders (React today). Seek and volume are containers: an adapter puts its framework's slider inside,
// bound to this state and api, so their keyboard, drag and ARIA come from the slider.
import { createController, definePrimitive } from "@ui-sdk/core";
import type { QualityLevel, VideoPlayerError } from "../types";
import { resolveVideoPlayerLabels, type VideoPlayerLabels } from "../video-player-labels";
import { type AttachedSource, attachSource } from "./media-source";

/** The speeds `setPlaybackRate` takes. */
export const VIDEO_PLAYBACK_RATES: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2];

export interface VideoPlayerOptions {
	/** HLS playlist (`.m3u8`) or a file the browser plays itself. */
	src?: string;
	/** Viewer token, sent as a bearer on HLS requests (private media). */
	token?: string;
	/** Session secret sent with the token when the token is session-bound. */
	sessionSecret?: string;
	/** Where playback starts, in seconds, once the metadata loads. */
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
	/** The last playlist or segment error, until playback recovers. */
	error: VideoPlayerError | null;
	labels: VideoPlayerLabels;
}

export interface VideoPlayerApi {
	play: () => Promise<void> | undefined;
	pause: () => void;
	togglePlay: () => void;
	/** Jumps to `seconds`, within the video. */
	seek: (seconds: number) => void;
	/** 0–1. */
	setVolume: (volume: number) => void;
	setMuted: (muted: boolean) => void;
	toggleMuted: () => void;
	/** One of `VIDEO_PLAYBACK_RATES`. */
	setPlaybackRate: (rate: number) => void;
	/** An index in `qualities`, or -1 for automatic. */
	setQuality: (level: number) => void;
	setFullscreen: (fullscreen: boolean) => Promise<void> | undefined;
	toggleFullscreen: () => Promise<void> | undefined;
	/** For the parts: connects the elements. Not for apps or agents. */
	internal: {
		attachVideo: (video: HTMLVideoElement) => () => void;
		attachRoot: (root: HTMLElement) => () => void;
	};
}

export type VideoPlayerController = Omit<VideoPlayerApi, "internal">;

/** A handle to drive a player from outside its parts. Pass it as the root's `controller`. */
export function createVideoPlayerController(): VideoPlayerController {
	return createController<VideoPlayerController>();
}

const initialState = (options: VideoPlayerOptions): VideoPlayerState => ({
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

const flag = (isOn: boolean) => (isOn ? "" : undefined);

function requireNumber(name: string, value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} must be a number.`);
	return value;
}

export const videoPlayer = definePrimitive({
	name: "video-player",
	options: {
		src: "string",
		token: "string",
		sessionSecret: "string",
		initialTime: "number",
		progressInterval: "number",
		labels: "value",
		controller: "value",
		onError: "callback",
		onEnded: "callback",
		onProgress: "callback",
	},
	// The state an agent's snapshot shows (the bridge reads `controlled`; no option controls these).
	controlled: ["playing", "currentTime", "duration", "volume", "muted", "playbackRate", "quality", "fullscreen"],
	state: (options: VideoPlayerOptions) => initialState(options),
	live: ["currentTime", "buffered"],
	api: (context): VideoPlayerApi => {
		const { store } = context;
		let video: HTMLVideoElement | null = null;
		let root: HTMLElement | null = null;
		let source: AttachedSource | null = null;
		let lastProgressAt = 0;
		let hasAppliedInitialTime = false;

		const load = () => {
			source?.detach();
			source = null;
			const { src, token, sessionSecret } = context.options();
			if (!video || !src) return;
			source = attachSource(video, {
				src,
				token,
				sessionSecret,
				onQualities: (qualities, quality) => store.set({ qualities, quality }),
				onQuality: (quality) => store.set({ quality }),
				onError: (error) => {
					store.set({ error });
					context.options().onError?.(error);
				},
			});
		};

		let loaded = context.options();
		context.onOptions((options) => {
			if (options.labels !== loaded.labels) store.set({ labels: resolveVideoPlayerLabels(options.labels) });
			const isNewSource =
				options.src !== loaded.src || options.token !== loaded.token || options.sessionSecret !== loaded.sessionSecret;
			loaded = options;
			if (isNewSource) load();
		});
		context.onDestroy(() => source?.detach());

		const mirror = (element: HTMLVideoElement) => {
			const handlers: Record<string, () => void> = {
				play: () => store.set({ playing: true, error: null }),
				pause: () => store.set({ playing: false }),
				ended: () => {
					store.set({ playing: false });
					context.options().onEnded?.();
				},
				durationchange: () => store.set({ duration: element.duration || 0 }),
				volumechange: () => store.set({ volume: element.volume, muted: element.muted }),
				ratechange: () => store.set({ playbackRate: element.playbackRate }),
				progress: () => {
					const { buffered } = element;
					if (buffered.length === 0 || !(element.duration > 0)) return;
					store.set({ buffered: (buffered.end(buffered.length - 1) / element.duration) * 100 });
				},
				timeupdate: () => {
					store.set({ currentTime: element.currentTime });
					const { onProgress, progressInterval } = context.options();
					if (!onProgress || !(element.duration > 0)) return;
					const now = Date.now();
					if (progressInterval && now - lastProgressAt < progressInterval) return;
					lastProgressAt = now;
					onProgress(element.currentTime, (element.currentTime / element.duration) * 100);
				},
				loadedmetadata: () => {
					store.set({ duration: element.duration || 0 });
					const { initialTime } = context.options();
					if (!initialTime || hasAppliedInitialTime) return;
					hasAppliedInitialTime = true;
					element.currentTime = initialTime;
				},
			};
			for (const [type, handler] of Object.entries(handlers)) element.addEventListener(type, handler);
			return () => {
				for (const [type, handler] of Object.entries(handlers)) element.removeEventListener(type, handler);
			};
		};

		const fullscreenTarget = () => root ?? video;
		const setFullscreen = (fullscreen: boolean) => {
			const target = fullscreenTarget();
			if (!target || fullscreen === !!document.fullscreenElement) return undefined;
			return fullscreen ? target.requestFullscreen() : document.exitFullscreen();
		};

		return {
			play: () => video?.play(),
			pause: () => video?.pause(),
			togglePlay: () => {
				if (!video) return;
				if (video.paused) void video.play();
				else video.pause();
			},
			seek: (seconds) => {
				const time = requireNumber("seek", seconds);
				if (!video) return;
				const { duration } = store.get();
				video.currentTime = Math.max(0, duration > 0 ? Math.min(time, duration) : time);
				store.set({ currentTime: video.currentTime });
			},
			setVolume: (volume) => {
				const level = requireNumber("setVolume", volume);
				if (!video) return;
				video.volume = Math.max(0, Math.min(1, level));
				if (video.volume > 0 && video.muted) video.muted = false;
			},
			setMuted: (muted) => {
				if (video) video.muted = !!muted;
			},
			toggleMuted: () => {
				if (video) video.muted = !video.muted;
			},
			setPlaybackRate: (rate) => {
				if (!VIDEO_PLAYBACK_RATES.includes(rate)) {
					throw new Error(`No speed ${rate}. Speeds: ${VIDEO_PLAYBACK_RATES.join(", ")}.`);
				}
				if (video) video.playbackRate = rate;
			},
			setQuality: (level) => {
				const { qualities } = store.get();
				if (level !== -1 && !qualities[level]) {
					const options = qualities.map((quality, index) => `${index} (${quality.height}p)`);
					throw new Error(`No quality ${level}. Qualities: -1 (automatic)${options.map((o) => `, ${o}`).join("")}.`);
				}
				source?.setQuality(level);
				store.set({ quality: level });
			},
			setFullscreen,
			toggleFullscreen: () => setFullscreen(!store.get().fullscreen),
			internal: {
				attachVideo: (element) => {
					video = element;
					const stopMirroring = mirror(element);
					store.set({ volume: element.volume, muted: element.muted, playbackRate: element.playbackRate });
					load();
					return () => {
						stopMirroring();
						source?.detach();
						source = null;
						if (video === element) video = null;
					};
				},
				attachRoot: (element) => {
					root = element;
					const handleFullscreenChange = () => store.set({ fullscreen: document.fullscreenElement === element });
					document.addEventListener("fullscreenchange", handleFullscreenChange);
					return () => {
						document.removeEventListener("fullscreenchange", handleFullscreenChange);
						if (root === element) root = null;
					};
				},
			},
		};
	},
	slots: (slot) => ({
		root: slot<object, VideoPlayerState>({
			role: "group",
			state: (state) => state,
			attrs: (state) => ({
				"aria-label": state.labels.player,
				"data-playing": flag(state.playing),
				"data-paused": flag(!state.playing),
				"data-muted": flag(state.muted),
				"data-fullscreen": flag(state.fullscreen),
				"data-error": flag(state.error !== null),
			}),
			bind: (el, { api }) => api.internal.attachRoot(el),
		}),
		video: slot({
			bind: (el, { api }) => {
				// Plays inline on iOS instead of going fullscreen. Set here: each framework spells the attribute its
				// own way (React's `playsInline`), the DOM takes this one everywhere.
				el.setAttribute("playsinline", "");
				return api.internal.attachVideo(el as HTMLVideoElement);
			},
		}),
		controls: slot({
			role: "group",
			attrs: (state) => ({ "aria-label": state.labels.controls }),
		}),
		play: slot<object, { playing: boolean }>({
			role: "button",
			focus: "native",
			press: ({ api }) => api.togglePlay(),
			state: (state) => ({ playing: state.playing }),
			attrs: (state) => ({
				type: "button",
				"aria-label": state.playing ? state.labels.pause : state.labels.play,
				"data-playing": flag(state.playing),
			}),
		}),
		mute: slot<object, { muted: boolean }>({
			role: "button",
			focus: "native",
			press: ({ api }) => api.toggleMuted(),
			state: (state) => ({ muted: state.muted }),
			attrs: (state) => ({
				type: "button",
				"aria-label": state.muted ? state.labels.unmute : state.labels.mute,
				"data-muted": flag(state.muted),
			}),
		}),
		fullscreen: slot<object, { fullscreen: boolean }>({
			role: "button",
			focus: "native",
			press: ({ api }) => void api.toggleFullscreen(),
			state: (state) => ({ fullscreen: state.fullscreen }),
			attrs: (state) => ({
				type: "button",
				"aria-label": state.fullscreen ? state.labels.exitFullscreen : state.labels.fullscreen,
				"data-fullscreen": flag(state.fullscreen),
			}),
		}),
		time: slot<object, { currentTime: number; duration: number }>({
			state: (state) => ({ currentTime: state.currentTime, duration: state.duration }),
		}),
		seek: slot<object, { currentTime: number; duration: number; buffered: number; label: string }>({
			state: (state) => ({
				currentTime: state.currentTime,
				duration: state.duration,
				buffered: state.buffered,
				label: state.labels.seek,
			}),
		}),
		volume: slot<object, { volume: number; muted: boolean; label: string }>({
			state: (state) => ({ volume: state.volume, muted: state.muted, label: state.labels.volume }),
		}),
	}),
	agent: {
		actions: ["play", "pause", "seek", "setVolume", "setMuted", "setPlaybackRate", "setQuality", "setFullscreen"],
	},
});
