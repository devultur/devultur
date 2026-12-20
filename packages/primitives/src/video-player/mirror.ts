// The <video>'s events, mirrored into the player's state: playing, time, duration, buffered. Volume, mute and speed go
// the other way, in playback-settings.ts. One mirror per player: `initialTime` applies once per source and `onProgress`
// keeps its pace across a rebound element.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Store = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>["store"];

export interface MirrorOptions {
	store: Store;
	options: () => VideoPlayerOptions;
	/** Playback started (the idle timer starts). */
	onPlay: () => void;
	/** Playback paused or ended (the controls stay). */
	onStop: () => void;
	onUnseekable: () => void;
	/** A reloaded source is on its way back to where it was: the time it reports until then is not the viewer's. */
	isResuming: () => boolean;
	/** The source stopped (a fatal error): frames that still play come from its buffer, and its error stays. */
	isStopped: () => boolean;
}

// A live stream's duration is Infinity: no length to seek within or show.
const durationOf = (element: HTMLVideoElement) => (Number.isFinite(element.duration) ? element.duration : 0);

export function createVideoMirror(mirror: MirrorOptions) {
	const { store, options, onPlay, onStop, isResuming, isStopped } = mirror;
	let lastProgressAt = 0;
	// The source `initialTime` was applied to.
	let initialTimeSource: string | undefined;

	const reportProgress = (element: HTMLVideoElement) => {
		const { onProgress, progressInterval } = options();
		if (!onProgress || !(element.duration > 0)) return;
		const now = Date.now();
		if (progressInterval && now - lastProgressAt < progressInterval) return;
		lastProgressAt = now;
		onProgress(element.currentTime, (element.currentTime / element.duration) * 100);
	};

	// Applied at the first metadata that comes with an `initialTime`, which may arrive after the player.
	const applyInitialTime = (element: HTMLVideoElement) => {
		const { initialTime, src } = options();
		if (!initialTime || initialTimeSource === src) return;
		initialTimeSource = src;
		element.currentTime = initialTime;
		// Before any timeupdate: a reload right away picks up here, not at 0.
		store.set({ currentTime: element.currentTime });
	};

	/** Follows `element` until the returned function is called. */
	return {
		/** A new source: its own `initialTime` applies, even on one it applied to before another without one. */
		forgetInitialTime: () => {
			initialTimeSource = undefined;
		},
		/** Follows `element` until the returned function is called. A new element starts at 0: `initialTime` applies. */
		follow: (element: HTMLVideoElement) => {
			initialTimeSource = undefined;
			return followElement(element);
		},
	};

	function followElement(element: HTMLVideoElement) {
		// A release can arrive before the slider renders disabled.
		const updateDuration = () => {
			const duration = durationOf(element);
			store.set({ duration });
			if (!(duration > 0)) mirror.onUnseekable();
		};
		const handlers: Record<string, () => void> = {
			play: () => {
				store.set({ playing: true, started: true });
				onPlay();
			},
			// Frames are coming again: a lesser error is over. A stopped source's stays: what plays is its buffer.
			playing: () => {
				if (store.get().playbackError && !isStopped()) store.set({ playbackError: null });
			},
			pause: () => {
				onStop();
				store.set({ playing: false, idle: false });
			},
			ended: () => {
				onStop();
				store.set({ playing: false, idle: false });
				options().onEnded?.();
			},
			durationchange: updateDuration,
			progress: () => {
				const { buffered } = element;
				if (buffered.length === 0 || !(element.duration > 0)) return;
				store.set({ buffered: (buffered.end(buffered.length - 1) / element.duration) * 100 });
			},
			timeupdate: () => {
				if (isResuming()) return;
				store.set({ currentTime: element.currentTime });
				reportProgress(element);
			},
			loadedmetadata: () => {
				updateDuration();
				applyInitialTime(element);
			},
		};
		for (const [type, handler] of Object.entries(handlers)) element.addEventListener(type, handler);
		return () => {
			for (const [type, handler] of Object.entries(handlers)) element.removeEventListener(type, handler);
		};
	}
}
