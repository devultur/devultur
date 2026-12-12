// Volume, mute and speed. The state holds them and the <video> follows it, so `volume`, `muted` and `playbackRate` work
// like any ui-sdk component's controlled options: every change, from a part, the api or the element itself, goes
// through `on<Key>Change`, and a controlled option decides.
import { createChange, type PrimitiveContext } from "@ui-sdk/core";
import { clampVolume, type VideoPlayerChangeOptions, type VideoPlayerOptions, type VideoPlayerState } from "./state";

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;

/** How long the element keeps a change of its own that a controlled option didn't take, before it goes back. */
export const SETTLE_MS = 1000;

/** Muted, or at volume 0: either way the viewer hears nothing, and the mute button says so. */
export const isSilent = (state: VideoPlayerState) => state.muted || state.volume === 0;

export const detailsOf = ({ reason = "imperative", event }: VideoPlayerChangeOptions = {}) => ({ reason, event });

export function createPlaybackSettings(context: Context) {
	const { store } = context;
	const change = createChange(context);
	let video: HTMLVideoElement | null = null;
	let hasAdopted = false;
	// While the element's own change goes through `on<Key>Change`: the element keeps every setting it changed.
	let isTakingElementChange = false;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	// The volume unmuting goes back to when the viewer had dragged it to 0.
	let audibleVolume = store.get().volume > 0 ? store.get().volume : 1;

	const apply = () => {
		const { volume, muted, playbackRate } = store.get();
		if (volume > 0) audibleVolume = volume;
		if (!video || isTakingElementChange) return;
		if (video.volume !== volume) video.volume = volume;
		if (video.muted !== muted) video.muted = muted;
		// The default too: loading a source again resets the speed to it.
		if (video.defaultPlaybackRate !== playbackRate) video.defaultPlaybackRate = playbackRate;
		if (video.playbackRate !== playbackRate) video.playbackRate = playbackRate;
	};
	const unsubscribe = store.subscribe(apply);

	const isFollowing = (element: HTMLVideoElement) => {
		const { volume, muted, playbackRate } = store.get();
		return element.volume === volume && element.muted === muted && element.playbackRate === playbackRate;
	};

	// The element changed on its own, like from the browser's controls or an extension. A change the state didn't take
	// (controlled, or canceled) is undone once a controlled option had time to follow.
	const handleElementChange = (event: Event) => {
		const element = video;
		if (!element || isFollowing(element)) return;
		const details = { reason: "media" as const, event };
		const { volume, muted, playbackRate } = store.get();
		isTakingElementChange = true;
		try {
			if (element.volume !== volume) change("volume", element.volume, details);
			if (element.muted !== muted) change("muted", element.muted, details);
			if (element.playbackRate !== playbackRate) change("playbackRate", element.playbackRate, details);
		} finally {
			isTakingElementChange = false;
		}
		if (isFollowing(element)) return;
		clearTimeout(settleTimer);
		settleTimer = setTimeout(apply, SETTLE_MS);
	};

	const setMuted = (muted: boolean, options?: VideoPlayerChangeOptions) => {
		const details = detailsOf(options);
		change("muted", muted, details);
		// Unmuting at volume 0 would stay silent: the last audible volume comes back.
		if (!muted && store.get().volume === 0) change("volume", audibleVolume, details);
	};

	context.onDestroy(() => {
		unsubscribe();
		clearTimeout(settleTimer);
	});

	return {
		setVolume: (volume: number, options?: VideoPlayerChangeOptions) => {
			const level = clampVolume(volume);
			const details = detailsOf(options);
			change("volume", level, details);
			// Turning the volume up unmutes, as on a phone.
			if (level > 0 && store.get().muted) change("muted", false, details);
		},
		setMuted,
		toggleMuted: (options?: VideoPlayerChangeOptions) => setMuted(!isSilent(store.get()), options),
		setPlaybackRate: (rate: number, options?: VideoPlayerChangeOptions) => {
			change("playbackRate", rate, detailsOf(options));
		},
		/** The element follows the settings until the returned function is called. */
		attach: (element: HTMLVideoElement) => {
			video = element;
			// The first <video>'s own `muted`, as a muted autoplay sets it, stands for `defaultMuted`.
			const { muted, defaultMuted } = context.options();
			if (!hasAdopted && element.muted && muted === undefined && defaultMuted === undefined) {
				store.set({ muted: true });
			}
			hasAdopted = true;
			apply();
			element.addEventListener("volumechange", handleElementChange);
			element.addEventListener("ratechange", handleElementChange);
			return () => {
				element.removeEventListener("volumechange", handleElementChange);
				element.removeEventListener("ratechange", handleElementChange);
				clearTimeout(settleTimer);
				if (video === element) video = null;
			};
		},
	};
}
