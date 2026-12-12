// The player's api: what its parts, a controller and an agent call. It drives the <video> the video part binds, and
// mirrors the element's events into the state.
import type { PrimitiveContext } from "@ui-sdk/core";
import { resolveVideoPlayerLabels } from "../video-player-labels";
import { createCaptionControl } from "./caption-control";
import { createIdleTimer } from "./idle";
import { type AttachedSource, attachSource } from "./media-source";
import { createMetricsControl } from "./metrics";
import { createVideoMirror } from "./mirror";
import { shortcutFor } from "./shortcuts";
import { VIDEO_PLAYBACK_RATES, type VideoPlayerOptions, type VideoPlayerState } from "./state";
import { createStoryboardPreviews } from "./storyboard-previews";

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
	let stopResuming = () => {};
	// The volume unmuting goes back to when the viewer had dragged it to 0.
	let audibleVolume = 1;
	const idle = createIdleTimer(store);
	const captions = createCaptionControl(context);
	const previews = createStoryboardPreviews(context);
	const metrics = createMetricsControl(context.options);
	const followVideo = createVideoMirror({
		store,
		options: context.options,
		onPlay: idle.wake,
		onStop: idle.stop,
		onAudibleVolume: (volume) => {
			audibleVolume = volume;
		},
	});

	// Picks up at `seconds` once the reloaded source's metadata is in.
	const resumeAt = (element: HTMLVideoElement, seconds: number) => {
		const resume = () => {
			element.currentTime = seconds;
		};
		element.addEventListener("loadedmetadata", resume, { once: true });
		stopResuming = () => element.removeEventListener("loadedmetadata", resume);
	};

	const load = ({ resumeFrom = 0 } = {}) => {
		source?.detach();
		source = null;
		stopResuming();
		// Nothing of the previous source carries over: loading another stops the element without the events that would
		// say so, and its renditions, choice of one and error belong to it.
		store.set({
			playing: false,
			currentTime: resumeFrom,
			duration: 0,
			buffered: 0,
			error: null,
			qualities: [],
			quality: -1,
		});
		const { src } = context.options();
		if (!video || !src) return;
		if (resumeFrom > 0) resumeAt(video, resumeFrom);
		source = attachSource(video, {
			src,
			access: () => context.options(),
			onQualities: (qualities, quality) => store.set({ qualities, quality }),
			onQuality: (quality) => store.set({ quality }),
			onError: (error) => {
				store.set({ error });
				context.options().onError?.(error);
			},
			onEngine: metrics.setHls,
		});
	};

	let previousOptions = context.options();
	context.onOptions((options) => {
		// Compared by content: an inline `labels={{…}}` is a new object on every render.
		if (JSON.stringify(options.labels) !== JSON.stringify(previousOptions.labels)) {
			store.set({ labels: resolveVideoPlayerLabels(options.labels) });
		}
		// Compared by content: an inline `playbackRates={[…]}` is a new array on every render.
		if (JSON.stringify(options.playbackRates) !== JSON.stringify(previousOptions.playbackRates)) {
			store.set({ rates: [...(options.playbackRates ?? VIDEO_PLAYBACK_RATES)] });
		}
		captions.handleOptions(options, previousOptions);
		previews.handleOptions(options, previousOptions);
		const isNewAccess =
			options.token !== previousOptions.token || options.sessionSecret !== previousOptions.sessionSecret;
		const isNewSource = options.src !== previousOptions.src;
		previousOptions = options;
		if (isNewSource) load();
		// New credentials apply at hls.js's next request, its own retries included. Only a source that stopped (a fatal
		// error, like a refused token) loads again with them, from where it was.
		else if (isNewAccess && store.get().error?.fatal) load({ resumeFrom: store.get().currentTime });
		// After the load: the engine being replaced is gone by now, so a new view never follows it.
		metrics.update();
	});
	context.onDestroy(() => {
		stopResuming();
		metrics.stop();
		source?.detach();
		previews.release();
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
				const stopFollowing = followVideo(element);
				store.set({ volume: element.volume, muted: element.muted, playbackRate: element.playbackRate });
				const stopMetrics = metrics.attach(element);
				load();
				previews.attach();
				captions.attach();
				return () => {
					stopFollowing();
					stopMetrics();
					// Another element may have taken its place already: its source stays.
					if (video !== element) return;
					source?.detach();
					source = null;
					previews.detach();
					video = null;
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
			preview: previews.preview,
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
