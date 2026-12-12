// The <video>'s events, mirrored into the player's state: playing, time, duration, volume, speed, buffered.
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
	/** The volume, whenever it changes to one above 0. */
	onAudibleVolume: (volume: number) => void;
	/** `initialTime` the first time it's asked for, then undefined: it applies once per player. */
	takeInitialTime: () => number | undefined;
}

/** Follows `element` until the returned function is called. */
export function mirrorVideo(
	element: HTMLVideoElement,
	{ store, options, onPlay, onStop, onAudibleVolume, takeInitialTime }: MirrorOptions,
) {
	let lastProgressAt = 0;
	const handlers: Record<string, () => void> = {
		play: () => {
			store.set({ playing: true, error: null });
			onPlay();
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
		durationchange: () => store.set({ duration: element.duration || 0 }),
		volumechange: () => {
			if (element.volume > 0) onAudibleVolume(element.volume);
			store.set({ volume: element.volume, muted: element.muted });
		},
		ratechange: () => store.set({ playbackRate: element.playbackRate }),
		progress: () => {
			const { buffered } = element;
			if (buffered.length === 0 || !(element.duration > 0)) return;
			store.set({ buffered: (buffered.end(buffered.length - 1) / element.duration) * 100 });
		},
		timeupdate: () => {
			store.set({ currentTime: element.currentTime });
			const { onProgress, progressInterval } = options();
			if (!onProgress || !(element.duration > 0)) return;
			const now = Date.now();
			if (progressInterval && now - lastProgressAt < progressInterval) return;
			lastProgressAt = now;
			onProgress(element.currentTime, (element.currentTime / element.duration) * 100);
		},
		loadedmetadata: () => {
			store.set({ duration: element.duration || 0 });
			const initialTime = takeInitialTime();
			if (initialTime) element.currentTime = initialTime;
		},
	};
	for (const [type, handler] of Object.entries(handlers)) element.addEventListener(type, handler);
	return () => {
		for (const [type, handler] of Object.entries(handlers)) element.removeEventListener(type, handler);
	};
}
