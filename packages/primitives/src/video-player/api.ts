// The player's api: what its parts, a controller and an agent call. It drives the <video> the video part binds, and
// mirrors the element's events into the state.
import { createFocusRecovery, type FocusRecovery, type PrimitiveContext } from "@ui-sdk/core";
import { resolveVideoPlayerLabels } from "../video-player-labels";
import type { VttCue } from "../vtt-parser";
import { createCaptionControl } from "./caption-control";
import { createControlsReach } from "./controls-reach";
import { createIdleTimer } from "./idle";
import { createMetricsControl } from "./metrics";
import { createVideoMirror } from "./mirror";
import { createPlaybackSettings } from "./playback-settings";
import { createScrub, type ScrubGesture } from "./scrub";
import { isHeldToggle, type Shortcut, shortcutFor } from "./shortcuts";
import { createSourceLoading } from "./source-loading";
import {
	clampVolume,
	VIDEO_PLAYBACK_RATES,
	type VideoPlayerChangeOptions,
	type VideoPlayerOptions,
	type VideoPlayerState,
} from "./state";
import { createStoryboardPreviews } from "./storyboard-previews";

export interface VideoPlayerApi {
	play: () => Promise<void> | undefined;
	pause: () => void;
	togglePlay: () => void;
	/** Jumps to `seconds`, within the video. */
	seek: (seconds: number) => void;
	/**
	 * 0–1, or it throws. Like the other settings, it goes through `onVolumeChange`, with `options.reason` (`imperative` unless a part
	 * says otherwise), and a controlled `volume` decides.
	 */
	setVolume: (volume: number, options?: VideoPlayerChangeOptions) => void;
	setMuted: (muted: boolean, options?: VideoPlayerChangeOptions) => void;
	toggleMuted: (options?: VideoPlayerChangeOptions) => void;
	/** One of the speeds offered (`rates`). */
	setPlaybackRate: (rate: number, options?: VideoPlayerChangeOptions) => void;
	/** An index in `qualities`, or -1 for automatic. */
	setQuality: (level: number) => void;
	/** A track's locale, or null to hide captions. */
	setCaption: (locale: string | null, options?: VideoPlayerChangeOptions) => void;
	toggleCaptions: (options?: VideoPlayerChangeOptions) => void;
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
		/** Writes how far the controls reach up the player, for the big play button and the caption to keep above. */
		attachControls: (controls: HTMLElement) => () => void;
		/** Something moved over or inside the player: show the controls again. */
		wake: () => void;
		/** The pointer left: while playing, hide them now. */
		sleep: () => void;
		/** Takes the focus to the player, so its keyboard shortcuts work. */
		focus: () => void;
		/** Sends the focus to the player when a part that hides itself, the big play button, leaves with it. */
		recovery: FocusRecovery;
		handleKey: (event: KeyboardEvent) => void;
		/** Where the pointer is on the seek bar, 0–1, or null once it leaves: the storyboard previews that time. */
		preview: (fraction: number | null) => void;
		/** The seek bar is moved to `seconds` by a pointer or a held key: the bar and the time show it until it ends. */
		beginScrub: (event: PointerEvent, control: HTMLElement, displayedTime: number) => void;
		watchSeek: (control: HTMLElement | null) => (() => void) | undefined;
		scrub: (seconds: number, gesture: ScrubGesture, control?: HTMLElement) => void;
	};
}

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const ignore = () => {};

function requireNumber(name: string, value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} must be a number.`);
	return value;
}

// Out of range is refused, as the <video> does, not clamped: an agent asking for 50 means half, not the full volume.
function requireVolume(value: unknown): number {
	const volume = requireNumber("setVolume", value);
	if (volume < 0 || volume > 1) throw new Error(`setVolume takes a volume from 0 to 1, not ${volume}.`);
	return volume;
}

// In its own tree: the page names the frame or the shadow host the player is in, not the player.
const isFullscreen = (element: Element) =>
	(element.getRootNode() as Document | ShadowRoot).fullscreenElement === element;

// Focus handed over on a press of the video or of big play: no focus ring, as ui-sdk's slider and disclosure focus on
// a pointer's press (a script's focus would otherwise show one). Apart, since TypeScript's DOM types lack the option.
const pointerFocus = { preventScroll: true, focusVisible: false };

// A level an agent's bridge passes as a string, as it turns one into a number for the volume and the speed (options it
// knows are numbers; no option names the quality). Only as the state writes it: the bridge compares the two as text, so
// "1.0" would go through once and fail the next time. Anything else meets the error that lists the qualities.
const toLevel = (level: unknown) =>
	typeof level === "string" && String(Number(level)) === level.trim() ? Number(level) : level;

function requireBoolean(name: string, value: unknown): boolean {
	if (typeof value !== "boolean") throw new Error(`${name} must be true or false.`);
	return value;
}

export function createVideoPlayerApi(context: Context): VideoPlayerApi {
	const { store } = context;
	let video: HTMLVideoElement | null = null;
	let root: HTMLElement | null = null;
	const reach = createControlsReach();
	const idle = createIdleTimer(store);
	// First: its listener sets the cues of a new caption before any other hears of it.
	const captions = createCaptionControl(context);
	const settings = createPlaybackSettings(context, () => root !== null);
	const previews = createStoryboardPreviews(context);
	const metrics = createMetricsControl(context.options);
	const scrub = createScrub(
		store,
		(seconds) => api.seek(seconds),
		() => (root ?? video)?.ownerDocument ?? (typeof document === "undefined" ? undefined : document),
	);
	const source = createSourceLoading(context, { video: () => video, onLoad: idle.stop, onEngine: metrics.setHls });
	const videoMirror = createVideoMirror({
		onUnseekable: scrub.stop,
		store,
		options: context.options,
		onPlay: () => {
			source.followPlayIntent(true);
			idle.wake();
		},
		onStop: () => {
			source.followPlayIntent(false);
			idle.stop();
		},
		isResuming: source.isResuming,
		isStopped: source.isStopped,
	});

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
			scrub.stop();
			videoMirror.forgetInitialTime();
			return source.load();
		}
		if (isNewAccess) source.takeNewAccess();
	});
	context.onDestroy(() => {
		scrub.stop();
		// The view's last beacon goes with the engine it played on, before the source lets go of it.
		metrics.stop();
		source.stop();
		previews.release();
		idle.stop();
	});

	const setFullscreen = (fullscreen: boolean) => {
		const target = root ?? video;
		// This player's own state: another element in fullscreen is no reason to skip or to exit.
		if (!target || fullscreen === isFullscreen(target)) return undefined;
		if (!fullscreen) return target.ownerDocument.exitFullscreen();
		if (typeof target.requestFullscreen === "function") return target.requestFullscreen();
		// iPhone Safari has no element fullscreen: only the video goes fullscreen, in the system player.
		(video as WebkitVideo | null)?.webkitEnterFullscreen?.();
		return undefined;
	};

	const runShortcut = (shortcut: Shortcut, event: KeyboardEvent) => {
		const { currentTime, volume } = store.get();
		const options = { reason: "shortcut", event } as const;
		if (shortcut.action === "seekBy") return api.seek(currentTime + shortcut.seconds);
		// Rounded: steps of 0.1 add up to 0.30000000000000004, which `onVolumeChange` would report.
		if (shortcut.action === "volumeBy")
			return api.setVolume(clampVolume(Math.round((volume + shortcut.amount) * 100) / 100), options);
		if (shortcut.action === "toggleMuted") return api.toggleMuted(options);
		if (shortcut.action === "toggleCaptions") return api.toggleCaptions(options);
		if (shortcut.action === "togglePlay") return api.togglePlay();
		// Fullscreen the browser refuses (a frame without `allow="fullscreen"`) leaves the player as it was.
		api.toggleFullscreen()?.catch(ignore);
	};

	const api: VideoPlayerApi = {
		play: () => {
			source.followPlayIntent(true);
			return video?.play();
		},
		pause: () => {
			source.followPlayIntent(false);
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
			scrub.stop();
			if (!video) return;
			const { duration } = store.get();
			const target = Math.max(0, duration > 0 ? Math.min(time, duration) : time);
			store.set({ currentTime: source.seek(video, target) });
		},
		setVolume: (volume, options) => settings.setVolume(requireVolume(volume), options),
		setMuted: (muted, options) => settings.setMuted(requireBoolean("setMuted", muted), options),
		toggleMuted: settings.toggleMuted,
		setPlaybackRate: (rate, options) => {
			const { rates } = store.get();
			if (!rates.includes(rate)) throw new Error(`No speed ${rate}. Speeds: ${rates.join(", ")}.`);
			settings.setPlaybackRate(rate, options);
		},
		setQuality: (input) => {
			const level = toLevel(input);
			const { qualities } = store.get();
			if (typeof level !== "number" || (level !== -1 && !(Number.isInteger(level) && qualities[level]))) {
				const offered = qualities.map((quality, index) => `, ${index} (${quality.height}p)`).join("");
				throw new Error(`No quality ${String(input)}. Qualities: -1 (automatic)${offered}.`);
			}
			source.setQuality(level);
			store.set({ quality: level });
		},
		setCaption: captions.set,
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
				const stopSettings = settings.attach(element);
				const stopMetrics = metrics.attach(element);
				source.load();
				previews.attach();
				captions.attach();
				return () => {
					stopFollowing();
					stopSettings();
					stopMetrics();
					// Another element may have taken its place already: its source stays.
					if (video !== element) return;
					scrub.stop();
					source.detach();
					previews.detach();
					video = null;
				};
			},
			attachRoot: (element) => {
				root = element;
				const { ownerDocument } = element;
				const handleFullscreenChange = () => store.set({ fullscreen: isFullscreen(element) });
				ownerDocument.addEventListener("fullscreenchange", handleFullscreenChange);
				const detachReach = reach.attachRoot(element);
				return () => {
					ownerDocument.removeEventListener("fullscreenchange", handleFullscreenChange);
					detachReach();
					if (root === element) root = null;
				};
			},
			attachControls: reach.attachControls,
			wake: idle.wake,
			sleep: idle.sleep,
			focus: () => root?.focus(pointerFocus),
			recovery: createFocusRecovery({ fallback: () => root }),
			preview: previews.preview,
			watchSeek: scrub.watchControl,
			beginScrub: scrub.beginPointer,
			scrub: scrub.to,
			handleKey: (event) => {
				idle.wake();
				const shortcut = shortcutFor(event);
				if (!shortcut) return;
				event.preventDefault();
				if (!isHeldToggle(event)) runShortcut(shortcut, event);
			},
		},
	};
	return api;
}
