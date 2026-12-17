// The player's api: what its parts, a controller and an agent call. It drives the <video> the video part binds, and
// mirrors the element's events into the state.
import type { PrimitiveContext } from "@ui-sdk/core";
import { resolveVideoPlayerLabels } from "../video-player-labels";
import type { VttCue } from "../vtt-parser";
import { createCaptionControl } from "./caption-control";
import { createIdleTimer } from "./idle";
import { type AttachedSource, attachSource, type MediaAccess } from "./media-source";
import { createMetricsControl } from "./metrics";
import { createVideoMirror } from "./mirror";
import { isHeldToggle, shortcutFor } from "./shortcuts";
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
	/** The player's state now. Through a controller, undefined until the player attaches. */
	getState: () => VideoPlayerState;
	/**
	 * Calls `listener` on every change of the state, until the returned function is called. A controller's own
	 * `subscribe` follows the player as it attaches and goes, like a transcript next to it does.
	 */
	subscribe: (listener: () => void) => () => void;
	/** The cues of the track for `locale`, from the file the captions load (once per URL, with the same credentials). */
	cuesFor: (locale: string) => Promise<VttCue[]>;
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

function requireBoolean(name: string, value: unknown): boolean {
	if (typeof value !== "boolean") throw new Error(`${name} must be true or false.`);
	return value;
}

// Where a reloaded source picks up, and whether it plays on. `time` is unknown when it was at the start: `initialTime`,
// if any, decides then.
type Resume = { time?: number; shouldPlay: boolean };

const isSameAccess = (options: VideoPlayerOptions, access: MediaAccess) =>
	options.token === access.token && options.sessionSecret === access.sessionSecret;

export function createVideoPlayerApi(context: Context): VideoPlayerApi {
	const { store } = context;
	let video: HTMLVideoElement | null = null;
	let root: HTMLElement | null = null;
	let source: AttachedSource | null = null;
	let stopResuming = () => {};
	// Where a reloaded source picks up, and whether it plays on, until its metadata is in.
	let pendingResume: Resume | null = null;
	// The viewer's play or pause while a reload is on its way decides whether it plays on: from the element's events,
	// and from the api, since a pause of the element the load already paused fires none.
	const followPlayIntent = (shouldPlay: boolean) => {
		if (pendingResume) pendingResume = { ...pendingResume, shouldPlay };
	};
	// The credentials the source loaded with, and whether it stopped: after a fatal error hls.js loads nothing more, and
	// what may still play is what it had buffered.
	let loadedAccess: MediaAccess = {};
	let isStopped = false;
	// The load that's current: a reload scheduled for an earlier one doesn't run.
	let loadId = 0;
	// The volume unmuting goes back to when the viewer had dragged it to 0.
	let audibleVolume = 1;
	const idle = createIdleTimer(store);
	const captions = createCaptionControl(context);
	const previews = createStoryboardPreviews(context);
	const metrics = createMetricsControl(context.options);
	const videoMirror = createVideoMirror({
		store,
		options: context.options,
		onPlay: () => {
			followPlayIntent(true);
			idle.wake();
		},
		onStop: () => {
			followPlayIntent(false);
			idle.stop();
		},
		onAudibleVolume: (volume) => {
			audibleVolume = volume;
		},
		isResuming: () => pendingResume !== null,
		isStopped: () => isStopped,
	});

	// Picks up once the reloaded source's metadata is in: where it was, or where a seek meanwhile moved it, playing again
	// if it was.
	const resumeAt = (element: HTMLVideoElement, resume: Resume) => {
		pendingResume = resume;
		const pickUp = () => {
			const { time, shouldPlay } = pendingResume ?? resume;
			pendingResume = null;
			if (time === undefined) {
				if (shouldPlay) element.play().catch(ignore);
				return;
			}
			element.currentTime = time;
			// Over the `initialTime` the metadata may have just applied, before any timeupdate.
			store.set({ currentTime: element.currentTime });
			if (shouldPlay) element.play().catch(ignore);
		};
		element.addEventListener("loadedmetadata", pickUp, { once: true });
		stopResuming = () => {
			pendingResume = null;
			element.removeEventListener("loadedmetadata", pickUp);
		};
	};

	const load = (resume?: Resume) => {
		source?.detach();
		source = null;
		stopResuming();
		isStopped = false;
		const id = ++loadId;
		idle.stop();
		// Nothing of the previous source carries over: loading another stops the element without the events that would
		// say so (the controls show again), and its renditions, choice of one and error belong to it.
		store.set({
			playing: false,
			idle: false,
			currentTime: resume?.time ?? 0,
			duration: 0,
			buffered: 0,
			error: null,
			qualities: [],
			quality: -1,
		});
		const { src, token, sessionSecret } = context.options();
		loadedAccess = { token, sessionSecret };
		if (!video || !src) return;
		if (resume && (resume.time !== undefined || resume.shouldPlay)) resumeAt(video, resume);
		source = attachSource(video, {
			src,
			access: () => context.options(),
			onQualities: (qualities, quality) => store.set({ qualities, quality }),
			onQuality: (quality) => store.set({ quality }),
			onError: (error) => {
				if (error.fatal) isStopped = true;
				// Credentials that arrived while the refused request was on its way: load again with them, after hls.js's
				// own error handling and the app's `onError`, whatever it does.
				if (error.fatal && !isSameAccess(context.options(), loadedAccess)) {
					queueMicrotask(() => {
						if (id === loadId && isStopped) reload();
					});
				}
				store.set({ error });
				context.options().onError?.(error);
			},
			onEngine: metrics.setHls,
		});
	};

	// Loads the stopped source again with the newest credentials, from where it was (or was about to pick up), playing
	// if it was.
	const reload = () => {
		const { currentTime, playing } = store.get();
		// At the start (nothing played yet), `initialTime`, if any, decides where.
		load(pendingResume ?? { time: currentTime > 0 ? currentTime : undefined, shouldPlay: playing });
	};

	let previousOptions = context.options();
	context.onOptions((options) => {
		// Compared by content: an inline `labels={{…}}` is a new object on every render.
		const isNewLabels = options.labels !== previousOptions.labels;
		if (isNewLabels && JSON.stringify(options.labels) !== JSON.stringify(previousOptions.labels)) {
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
		// Before the load: a view that ends here flushes with the engine it played on. The next one follows the old
		// engine only until the load lets go of it, before destroying it.
		metrics.update();
		if (isNewSource) {
			videoMirror.forgetInitialTime();
			return load();
		}
		if (!isNewAccess) return;
		// New credentials apply at hls.js's next request, its own retries included. Only a source that stopped (a fatal
		// error, like a refused token) loads again with them; a lesser error is likely over with them, and hls.js
		// reports it again if not.
		if (isStopped) return reload();
		if (store.get().error) store.set({ error: null });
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
		play: () => {
			followPlayIntent(true);
			return video?.play();
		},
		pause: () => {
			followPlayIntent(false);
			video?.pause();
		},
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
			const target = Math.max(0, duration > 0 ? Math.min(time, duration) : time);
			// A source reloading picks up here instead of where it was.
			if (pendingResume) pendingResume = { ...pendingResume, time: target };
			video.currentTime = target;
			store.set({ currentTime: pendingResume?.time ?? video.currentTime });
		},
		setVolume: (volume) => {
			const level = requireNumber("setVolume", volume);
			if (!video) return;
			video.volume = Math.max(0, Math.min(1, level));
			if (video.volume > 0) audibleVolume = video.volume;
			if (video.volume > 0 && video.muted) video.muted = false;
		},
		setMuted: (muted) => setMuted(requireBoolean("setMuted", muted)),
		toggleMuted: () => setMuted(!isSilent(store.get())),
		setPlaybackRate: (rate) => {
			const { rates } = store.get();
			if (!rates.includes(rate)) throw new Error(`No speed ${rate}. Speeds: ${rates.join(", ")}.`);
			if (!video) return;
			// The default too: loading a source again resets the speed to it.
			video.defaultPlaybackRate = rate;
			video.playbackRate = rate;
		},
		setQuality: (level) => {
			const { qualities } = store.get();
			if (level !== -1 && !(Number.isInteger(level) && qualities[level])) {
				const offered = qualities.map((quality, index) => `, ${index} (${quality.height}p)`).join("");
				throw new Error(`No quality ${level}. Qualities: -1 (automatic)${offered}.`);
			}
			source?.setQuality(level);
			store.set({ quality: level });
		},
		setCaptions: captions.set,
		toggleCaptions: captions.toggle,
		getState: () => store.get(),
		subscribe: (listener) => store.subscribe(listener),
		cuesFor: captions.cuesFor,
		setFullscreen: (fullscreen) => setFullscreen(requireBoolean("setFullscreen", fullscreen)),
		toggleFullscreen: () => setFullscreen(!store.get().fullscreen),
		internal: {
			attachVideo: (element) => {
				video = element;
				const stopFollowing = videoMirror.follow(element);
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
				if (isHeldToggle(event)) return;
				const { currentTime, volume } = store.get();
				if (shortcut.action === "seekBy") api.seek(currentTime + shortcut.seconds);
				else if (shortcut.action === "volumeBy") api.setVolume(volume + shortcut.amount);
				// Fullscreen the browser refuses (a frame without `allow="fullscreen"`) leaves the player as it was.
				else Promise.resolve(api[shortcut.action]()).catch(ignore);
			},
		},
	};
	return api;
}
