// The player's api: what its parts, a controller and an agent call. It drives the <video> the video part binds, and
// mirrors the element's events into the state.
import type { PrimitiveContext } from "@ui-sdk/core";
import { resolveVideoPlayerLabels } from "../video-player-labels";
import { createCueFiles } from "./captions";
import { type AttachedSource, attachSource, type MediaAccess } from "./media-source";
import { shortcutFor } from "./shortcuts";
import { VIDEO_PLAYBACK_RATES, type VideoPlayerOptions, type VideoPlayerState } from "./state";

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
	};
}

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const ignore = () => {};

/** Muted, or at volume 0: either way the viewer hears nothing, and the mute button says so. */
export const isSilent = (state: VideoPlayerState) => state.muted || state.volume === 0;

/** Controls hide after this long without movement, while playing. */
export const IDLE_TIMEOUT_MS = 3000;

function requireNumber(name: string, value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} must be a number.`);
	return value;
}

function requireBoolean(name: string, value: unknown): boolean {
	if (typeof value !== "boolean") throw new Error(`${name} must be true or false.`);
	return value;
}

// A live stream's duration is Infinity: no length to seek within or show.
const durationOf = (element: HTMLVideoElement) => (Number.isFinite(element.duration) ? element.duration : 0);

// Where a reloaded source picks up, and whether it plays on. `time` is unknown when it was at the start: `initialTime`,
// if any, decides then.
type Resume = { time?: number; shouldPlay: boolean };

const isSameAccess = (options: VideoPlayerOptions, access: MediaAccess) =>
	options.token === access.token && options.sessionSecret === access.sessionSecret;
const listOf = (items: string[]) => (items.length > 0 ? items.join(", ") : "none");

export function createVideoPlayerApi(context: Context): VideoPlayerApi {
	const { store } = context;
	let video: HTMLVideoElement | null = null;
	let root: HTMLElement | null = null;
	let source: AttachedSource | null = null;
	let lastProgressAt = 0;
	// The source `initialTime` was applied to: it applies once per source.
	let initialTimeSource: string | undefined;
	let stopResuming = () => {};
	// Where a reloaded source picks up, and whether it plays on, until its metadata is in.
	let pendingResume: Resume | null = null;
	// The credentials the source loaded with, and whether it stopped: after a fatal error hls.js loads nothing more, and
	// what may still play is what it had buffered.
	let loadedAccess: MediaAccess = {};
	let isStopped = false;
	// The load that's current: a reload scheduled for an earlier one doesn't run.
	let loadId = 0;
	let hasAppliedDefaultCaption = false;
	// The volume unmuting goes back to when the viewer had dragged it to 0.
	let audibleVolume = 1;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	let captionRequest = 0;
	const cueFiles = createCueFiles(() => context.options());

	// The viewer's play or pause while a reload is on its way decides whether it plays on: from the element's events,
	// and from the api, since a pause of the element the load already paused fires none.
	const followPlayIntent = (shouldPlay: boolean) => {
		if (pendingResume) pendingResume = { ...pendingResume, shouldPlay };
	};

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
		// Nothing of the previous source carries over: loading another stops the element without the events that would
		// say so, and its renditions, choice of one and error belong to it.
		store.set({
			playing: false,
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
		});
	};

	// Loads the stopped source again with the newest credentials, from where it was (or was about to pick up), playing
	// if it was.
	const reload = () => {
		const { currentTime, playing } = store.get();
		// At the start (nothing played yet), `initialTime`, if any, decides where.
		load(pendingResume ?? { time: currentTime > 0 ? currentTime : undefined, shouldPlay: playing });
	};

	const stopIdleTimer = () => {
		clearTimeout(idleTimer);
		idleTimer = undefined;
	};
	const wake = () => {
		stopIdleTimer();
		if (store.get().idle) store.set({ idle: false });
		if (store.get().playing) idleTimer = setTimeout(() => store.set({ idle: true }), IDLE_TIMEOUT_MS);
	};
	const sleep = () => {
		stopIdleTimer();
		if (store.get().playing) store.set({ idle: true });
	};

	const setCaptions = (locale: string | null) => {
		const { captions } = store.get();
		const track = locale === null ? undefined : captions.find((caption) => caption.locale === locale);
		if (locale !== null && !track) {
			const offered = captions.map((caption) => `${caption.locale} (${caption.label})`);
			throw new Error(`No captions "${locale}". Captions: ${listOf(offered)}; null hides them.`);
		}
		const request = ++captionRequest;
		const file = track && cueFiles.fileFor(track);
		store.set({ caption: locale, cues: file?.cues ?? [] });
		if (!file || file.cues) return;
		file.loading
			.then((cues) => {
				if (request === captionRequest) store.set({ cues });
			})
			.catch((error: unknown) => console.warn("[devultur] captions:", error));
	};

	let previousOptions = context.options();
	context.onOptions((options) => {
		// Compared by content: an inline `labels={{…}}` is a new object on every render.
		const isNewLabels = options.labels !== previousOptions.labels;
		if (isNewLabels && JSON.stringify(options.labels) !== JSON.stringify(previousOptions.labels)) {
			store.set({ labels: resolveVideoPlayerLabels(options.labels) });
		}
		if (options.playbackRates !== previousOptions.playbackRates) {
			store.set({ rates: [...(options.playbackRates ?? VIDEO_PLAYBACK_RATES)] });
		}
		if (options.captions !== previousOptions.captions || options.token !== previousOptions.token) {
			cueFiles.reset();
			store.set({ captions: options.captions ?? [] });
			const { caption } = store.get();
			const isStillOffered = options.captions?.some((track) => track.locale === caption);
			setCaptions(caption && isStillOffered ? caption : null);
		}
		const isNewAccess =
			options.token !== previousOptions.token || options.sessionSecret !== previousOptions.sessionSecret;
		const isNewSource = options.src !== previousOptions.src;
		previousOptions = options;
		if (isNewSource) {
			// Its own `initialTime` applies, even back on a source it applied to before another without one.
			initialTimeSource = undefined;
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
		source?.detach();
		stopIdleTimer();
	});

	const mirror = (element: HTMLVideoElement) => {
		const handlers: Record<string, () => void> = {
			play: () => {
				store.set({ playing: true });
				followPlayIntent(true);
				wake();
			},
			// Frames are coming again: a lesser error is over. A stopped source's stays: what plays is its buffer.
			playing: () => {
				if (store.get().error && !isStopped) store.set({ error: null });
			},
			pause: () => {
				stopIdleTimer();
				store.set({ playing: false, idle: false });
				followPlayIntent(false);
			},
			ended: () => {
				stopIdleTimer();
				store.set({ playing: false, idle: false });
				context.options().onEnded?.();
			},
			durationchange: () => store.set({ duration: durationOf(element) }),
			volumechange: () => {
				if (element.volume > 0) audibleVolume = element.volume;
				store.set({ volume: element.volume, muted: element.muted });
			},
			ratechange: () => store.set({ playbackRate: element.playbackRate }),
			progress: () => {
				const { buffered } = element;
				if (buffered.length === 0 || !(element.duration > 0)) return;
				store.set({ buffered: (buffered.end(buffered.length - 1) / element.duration) * 100 });
			},
			timeupdate: () => {
				// A reloading source reports 0 until it picks up where it was.
				if (pendingResume) return;
				store.set({ currentTime: element.currentTime });
				const { onProgress, progressInterval } = context.options();
				if (!onProgress || !(element.duration > 0)) return;
				const now = Date.now();
				if (progressInterval && now - lastProgressAt < progressInterval) return;
				lastProgressAt = now;
				onProgress(element.currentTime, (element.currentTime / element.duration) * 100);
			},
			loadedmetadata: () => {
				store.set({ duration: durationOf(element) });
				const { initialTime, src } = context.options();
				if (!initialTime || initialTimeSource === src) return;
				initialTimeSource = src;
				element.currentTime = initialTime;
				// Before any timeupdate: a reload right away picks up here, not at 0.
				store.set({ currentTime: element.currentTime });
			},
		};
		for (const [type, handler] of Object.entries(handlers)) element.addEventListener(type, handler);
		return () => {
			for (const [type, handler] of Object.entries(handlers)) element.removeEventListener(type, handler);
		};
	};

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
		setCaptions,
		toggleCaptions: () => {
			const { caption, captions } = store.get();
			if (caption) return setCaptions(null);
			const preferred = captions.find((track) => track.locale === context.options().defaultCaption) ?? captions[0];
			if (preferred) setCaptions(preferred.locale);
		},
		setFullscreen: (fullscreen) => setFullscreen(requireBoolean("setFullscreen", fullscreen)),
		toggleFullscreen: () => setFullscreen(!store.get().fullscreen),
		internal: {
			attachVideo: (element) => {
				video = element;
				// A new element starts at 0: `initialTime` applies to it.
				initialTimeSource = undefined;
				const stopMirroring = mirror(element);
				store.set({ volume: element.volume, muted: element.muted, playbackRate: element.playbackRate });
				load();
				const { defaultCaption } = context.options();
				if (defaultCaption && !hasAppliedDefaultCaption) {
					hasAppliedDefaultCaption = true;
					if (store.get().captions.some((track) => track.locale === defaultCaption)) setCaptions(defaultCaption);
				}
				return () => {
					stopMirroring();
					// Another element may have taken its place already: its source stays.
					if (video !== element) return;
					source?.detach();
					source = null;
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
			wake,
			sleep,
			handleKey: (event) => {
				wake();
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
