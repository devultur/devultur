// The player's api: what its parts, a controller and an agent call. It drives the <video> the video part binds, and
// mirrors the element's events into the state.
import type { PrimitiveContext } from "@ui-sdk/core";
import type Hls from "hls.js";
import { resolveVideoPlayerLabels } from "../video-player-labels";
import { createCaptionControl } from "./caption-control";
import { createIdleTimer } from "./idle";
import { type AttachedSource, attachSource } from "./media-source";
import { type AttachedMetrics, attachPlaybackMetrics } from "./metrics";
import { mirrorVideo } from "./mirror";
import { shortcutFor } from "./shortcuts";
import { VIDEO_PLAYBACK_RATES, type VideoPlayerOptions, type VideoPlayerState } from "./state";
import { type LoadedStoryboard, loadStoryboard } from "./storyboard-loader";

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
	/** One of the speeds offered (`rates`). */
	setPlaybackRate: (rate: number) => void;
	/** An index in `qualities`, or -1 for automatic. */
	setQuality: (level: number) => void;
	/** A track's locale, or null to hide captions. */
	setCaptions: (locale: string | null) => void;
	toggleCaptions: () => void;
	setFullscreen: (fullscreen: boolean) => Promise<void> | undefined;
	toggleFullscreen: () => Promise<void> | undefined;
	/** For the parts: connects the elements and the pointer and keyboard. Not for apps or agents. */
	internal: {
		attachVideo: (video: HTMLVideoElement) => () => void;
		attachRoot: (root: HTMLElement) => () => void;
		/** Something moved over or inside the player: show the controls again. */
		wake: () => void;
		/** The pointer left: while playing, hide them now. */
		sleep: () => void;
		handleKey: (event: KeyboardEvent) => void;
		/** Where the pointer is on the seek bar, 0–1, or null once it leaves: the storyboard previews that time. */
		preview: (fraction: number | null) => void;
	};
}

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const ignore = () => {};

/** Muted, or at volume 0: either way the viewer hears nothing, and the mute button says so. */
export const isSilent = (state: VideoPlayerState) => state.muted || state.volume === 0;

function requireNumber(name: string, value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} must be a number.`);
	return value;
}

export function createVideoPlayerApi(context: Context): VideoPlayerApi {
	const { store } = context;
	let video: HTMLVideoElement | null = null;
	let root: HTMLElement | null = null;
	let source: AttachedSource | null = null;
	let hls: Hls | null = null;
	let metrics: AttachedMetrics | null = null;
	let storyboard: LoadedStoryboard | null = null;
	let storyboardRequest = 0;
	let hasAppliedInitialTime = false;
	// The volume unmuting goes back to when the viewer had dragged it to 0.
	let audibleVolume = 1;
	const idle = createIdleTimer(store);
	const captions = createCaptionControl(context);

	const load = () => {
		source?.detach();
		source = null;
		// Nothing of the previous source carries over: its renditions, its choice of one, its error.
		store.set({ error: null, qualities: [], quality: -1 });
		const { src } = context.options();
		if (!video || !src) return;
		source = attachSource(video, {
			src,
			access: () => context.options(),
			onQualities: (qualities, quality) => store.set({ qualities, quality }),
			onQuality: (quality) => store.set({ quality }),
			onError: (error) => {
				store.set({ error });
				context.options().onError?.(error);
			},
			onEngine: (engine) => {
				hls = engine;
				metrics?.setHls(engine);
			},
		});
	};

	// A view's metrics: one per source, kept when only the token changes.
	const startMetrics = () => {
		metrics?.detach();
		metrics = null;
		const { src, metrics: isEnabled } = context.options();
		if (!video || !src) return;
		metrics = attachPlaybackMetrics(video, { src, isEnabled, token: () => context.options().token });
		metrics?.setHls(hls);
	};

	const loadPreviews = () => {
		const request = ++storyboardRequest;
		storyboard?.release();
		storyboard = null;
		store.set({ storyboard: [], preview: null });
		const { storyboard: src, token, sessionSecret } = context.options();
		if (!video || !src) return;
		loadStoryboard(src, { token, sessionSecret })
			.then((loaded) => {
				if (request !== storyboardRequest) return loaded.release();
				storyboard = loaded;
				store.set({ storyboard: loaded.cues });
			})
			.catch((error: unknown) => console.warn("[devultur] storyboard:", error));
	};

	let loaded = context.options();
	context.onOptions((options) => {
		// Compared by content: an inline `labels={{…}}` is a new object on every render.
		if (JSON.stringify(options.labels) !== JSON.stringify(loaded.labels)) {
			store.set({ labels: resolveVideoPlayerLabels(options.labels) });
		}
		// Compared by content: an inline `playbackRates={[…]}` is a new array on every render.
		if (JSON.stringify(options.playbackRates) !== JSON.stringify(loaded.playbackRates)) {
			store.set({ rates: [...(options.playbackRates ?? VIDEO_PLAYBACK_RATES)] });
		}
		captions.handleOptions(options, loaded);
		const isNewAccess = options.token !== loaded.token || options.sessionSecret !== loaded.sessionSecret;
		const isNewView = options.src !== loaded.src || options.metrics !== loaded.metrics;
		const isNewStoryboard = options.storyboard !== loaded.storyboard || isNewAccess;
		const isNewSource = options.src !== loaded.src;
		loaded = options;
		if (isNewView) startMetrics();
		// New credentials apply at the next request; only a source that failed (a 401) loads again with them.
		if (isNewSource || (isNewAccess && store.get().error)) load();
		if (isNewStoryboard) loadPreviews();
	});
	context.onDestroy(() => {
		metrics?.detach();
		source?.detach();
		storyboardRequest++;
		storyboard?.release();
		idle.stop();
	});

	const setFullscreen = (fullscreen: boolean) => {
		const target = root ?? video;
		// This player's own state: another element in fullscreen is no reason to skip or to exit.
		if (!target || fullscreen === (document.fullscreenElement === target)) return undefined;
		if (!fullscreen) return document.exitFullscreen();
		if (typeof target.requestFullscreen === "function") return target.requestFullscreen();
		// iPhone Safari has no element fullscreen: only the video goes fullscreen, in the system player.
		(video as WebkitVideo | null)?.webkitEnterFullscreen?.();
		return undefined;
	};

	const setMuted = (muted: boolean) => {
		if (!video) return;
		video.muted = muted;
		// Unmuting a video at volume 0 would stay silent: it gets its last audible volume back.
		if (!muted && video.volume === 0) video.volume = audibleVolume;
	};

	const api: VideoPlayerApi = {
		play: () => video?.play(),
		pause: () => video?.pause(),
		togglePlay: () => {
			if (!video) return;
			// A play the browser refuses (autoplay rules, no source yet) leaves the video paused, which the state
			// already shows.
			if (video.paused) video.play().catch(ignore);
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
			if (video.volume > 0) audibleVolume = video.volume;
			if (video.volume > 0 && video.muted) video.muted = false;
		},
		setMuted: (muted) => setMuted(!!muted),
		toggleMuted: () => setMuted(!isSilent(store.get())),
		setPlaybackRate: (rate) => {
			const { rates } = store.get();
			if (!rates.includes(rate)) throw new Error(`No speed ${rate}. Speeds: ${rates.join(", ")}.`);
			if (video) video.playbackRate = rate;
		},
		setQuality: (level) => {
			const { qualities } = store.get();
			if (level !== -1 && !qualities[level]) {
				const offered = qualities.map((quality, index) => `, ${index} (${quality.height}p)`).join("");
				throw new Error(`No quality ${level}. Qualities: -1 (automatic)${offered}.`);
			}
			source?.setQuality(level);
			store.set({ quality: level });
		},
		setCaptions: captions.set,
		toggleCaptions: captions.toggle,
		setFullscreen,
		toggleFullscreen: () => setFullscreen(!store.get().fullscreen),
		internal: {
			attachVideo: (element) => {
				video = element;
				const stopMirroring = mirrorVideo(element, {
					store,
					options: context.options,
					onPlay: idle.wake,
					onStop: idle.stop,
					onAudibleVolume: (volume) => {
						audibleVolume = volume;
					},
					takeInitialTime: () => {
						if (hasAppliedInitialTime) return undefined;
						hasAppliedInitialTime = true;
						return context.options().initialTime;
					},
				});
				store.set({ volume: element.volume, muted: element.muted, playbackRate: element.playbackRate });
				startMetrics();
				load();
				loadPreviews();
				captions.attach();
				return () => {
					stopMirroring();
					metrics?.detach();
					metrics = null;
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
			wake: idle.wake,
			sleep: idle.sleep,
			preview: (fraction) => {
				const { duration, storyboard: frames, preview } = store.get();
				const time = fraction === null || frames.length === 0 || !(duration > 0) ? null : fraction * duration;
				if (time !== preview) store.set({ preview: time });
			},
			handleKey: (event) => {
				idle.wake();
				const shortcut = shortcutFor(event);
				if (!shortcut) return;
				event.preventDefault();
				const { currentTime, volume } = store.get();
				if (shortcut.action === "seekBy") api.seek(currentTime + shortcut.seconds);
				else if (shortcut.action === "volumeBy") api.setVolume(volume + shortcut.amount);
				else void api[shortcut.action]();
			},
		},
	};
	return api;
}
