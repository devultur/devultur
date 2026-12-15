// Volume, mute and speed. The state holds them and the <video> follows it, so `volume`, `muted` and `playbackRate` work
// like any ui-sdk component's controlled options: every change, from a part, the api or the element itself, goes
// through `on<Key>Change`, and a controlled option decides.
import { type ChangeSource, createChange, type PrimitiveContext } from "@ui-sdk/core";
import {
	detailsOf,
	isSilent,
	type VideoPlayerChangeOptions,
	type VideoPlayerOptions,
	type VideoPlayerState,
} from "./state";

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;
type SoundDetails = ReturnType<typeof detailsOf> & { source?: ChangeSource };
type SoundRequest = {
	key: "volume" | "muted";
	value: number | boolean;
	details: SoundDetails;
	src: string | undefined;
	isSuperseded: boolean;
	shouldKeepMuted: boolean;
	expires: number;
	isControlled: boolean;
};

/** How long the element keeps a change of its own that a controlled option didn't take, before it goes back. */
export const SETTLE_MS = 1000;

type Setting = "volume" | "muted" | "playbackRate";
const SOUND_SETTINGS: readonly Setting[] = ["volume", "muted"];
const RATE_SETTINGS: readonly Setting[] = ["playbackRate"];
const SETTINGS = [...SOUND_SETTINGS, ...RATE_SETTINGS];

// Within a rounding: an engine may keep the volume in less precision than it was given.
const isSameVolume = (a: number, b: number) => a === b || (a > 0 && b > 0 && Math.abs(a - b) < 0.001);

// Where the element differs from the state.
function differences(element: HTMLVideoElement, state: VideoPlayerState, settings: readonly Setting[]): Setting[] {
	return settings.filter((setting) =>
		setting === "volume" ? !isSameVolume(element.volume, state.volume) : element[setting] !== state[setting],
	);
}

export function createPlaybackSettings(context: Context, hasBoundRoot: () => boolean) {
	const { store } = context;
	// Activity unbinds the root before the controller is released. Nested and later requests in
	// that window must wait for the same player to return. A headless primitive has no root to wait for.
	let hasMountedRoot = false;
	let activeRequest: SoundRequest | undefined;
	// Keep the SDK's source for the second change even if the player is hidden between callbacks.
	const change = createChange({
		...context,
		options: (): VideoPlayerOptions => {
			const options = context.options();
			const request = activeRequest;
			if (!request) return options;
			return {
				...options,
				onVolumeChange: (volume, details) => {
					request.details.source = details.source;
					options.onVolumeChange?.(volume, details);
				},
				onMutedChange: (muted, details) => {
					request.details.source = details.source;
					options.onMutedChange?.(muted, details);
				},
			};
		},
	});
	let video: HTMLVideoElement | null = null;
	let hasAdopted = false;
	// While the element's own change goes through `on<Key>Change`: the element keeps every setting it changed.
	let nativeChange: { element: HTMLVideoElement; settings: readonly Setting[] } | undefined;
	const settleTimers = new Map<readonly Setting[], ReturnType<typeof setTimeout>>();
	const clearSettleTimers = () => {
		for (const timer of settleTimers.values()) clearTimeout(timer);
		settleTimers.clear();
	};
	// The volume unmuting goes back to when the viewer had dragged it to 0.
	let audibleVolume = store.get().volume > 0 ? store.get().volume : 1;
	let pendingUnmute: SoundRequest | undefined;
	let unmuteTimer: ReturnType<typeof setTimeout> | undefined;

	const cancelUnmute = () => {
		if (!pendingUnmute) return;
		pendingUnmute = undefined;
		clearTimeout(unmuteTimer);
	};
	context.onOptions((options) => {
		const { src } = options;
		// The app can replace the source synchronously inside a change callback, before an unmute is pending.
		if (activeRequest && src !== activeRequest.src) activeRequest.isSuperseded = true;
		if (
			pendingUnmute &&
			(src !== pendingUnmute.src || pendingUnmute.isControlled !== (options[pendingUnmute.key] !== undefined))
		)
			cancelUnmute();
	});

	const resumeUnmute = () => {
		if (!pendingUnmute) return;
		const { key, value, details, expires } = pendingUnmute;
		if (hasMountedRoot && !hasBoundRoot()) return;
		if (Date.now() >= expires) return cancelUnmute();
		// Earlier controlled responses may still arrive before the requested value.
		const state = store.get();
		if (state[key] !== value) return;
		cancelUnmute();
		if (key === "muted") {
			if (state.volume === 0) requestSound("volume", audibleVolume, details);
			return;
		}
		if (state.muted) requestSound("muted", false, details);
	};

	const followSound = (request: SoundRequest | undefined) => {
		if (!request) return;
		const { key, value, expires } = request;
		const state = store.get();
		if (key === "volume" && (value === 0 || !state.muted)) return;
		if (key === "muted" && (value || state.volume !== 0)) return;
		if (!request.isControlled && state[key] !== value) return;
		const remaining = expires - Date.now();
		if (remaining <= 0) return;
		pendingUnmute = request;
		resumeUnmute();
		if (pendingUnmute === request) unmuteTimer = setTimeout(cancelUnmute, remaining);
	};

	const write: Record<Setting, (element: HTMLVideoElement, state: VideoPlayerState) => void> = {
		volume: (element, { volume }) => {
			if (isSameVolume(element.volume, volume)) return;
			element.volume = volume;
			// iPhone and iPad leave the volume to the device, and the element keeps 1: the state shows what plays, with
			// no `onVolumeChange` to overwrite what the app kept.
			if (!isSameVolume(element.volume, volume)) store.set({ volume: element.volume });
		},
		muted: (element, { muted }) => {
			if (element.muted !== muted) element.muted = muted;
		},
		// The default too: loading a source again resets the speed to it.
		playbackRate: (element, { playbackRate }) => {
			if (element.defaultPlaybackRate !== playbackRate) element.defaultPlaybackRate = playbackRate;
			if (element.playbackRate !== playbackRate) element.playbackRate = playbackRate;
		},
	};

	const apply = (settings: readonly Setting[] = SETTINGS) => {
		const state = store.get();
		if (state.volume > 0) audibleVolume = state.volume;
		if (!video) return;
		for (const setting of settings) {
			if (nativeChange?.element === video && nativeChange.settings.includes(setting)) continue;
			write[setting](video, state);
		}
	};
	// Only the settings: other writes, like each `timeupdate`, leave the element alone.
	const unsubscribe = store.subscribe((_liveOnly, _delivered, changed) => {
		if (changed.includes("playbackRate")) apply(RATE_SETTINGS);
		if (!changed.includes("volume") && !changed.includes("muted")) return;
		apply(SOUND_SETTINGS);
		if (!pendingUnmute) return;
		if (changed.includes(pendingUnmute.key === "volume" ? "muted" : "volume")) return cancelUnmute();
		resumeUnmute();
	});

	// The element changed on its own, like from the browser's controls or an extension. A change the state didn't take
	// goes back: a canceled one at once, one a controlled option didn't take once the option had time to follow.
	const handleElementChange = (event: Event) => {
		const element = video;
		if (!element) return;
		// An unrelated event must not replay a controlled value that is still waiting for its owner.
		const settings = event.type === "ratechange" ? RATE_SETTINGS : SOUND_SETTINGS;
		const changed = differences(element, store.get(), settings);
		if (changed.length === 0) return;
		const details = { reason: "media" as const, event };
		const rejected = new Set<Setting>();
		const previousChange = nativeChange;
		nativeChange = { element, settings };
		try {
			for (const setting of changed) {
				const accepted =
					setting === "playbackRate"
						? change(setting, element[setting], details)
						: requestSound(setting, element[setting], { ...details });
				if (!accepted) rejected.add(setting);
				// A callback can synchronously replace the video. Its successor has its own settings.
				if (video !== element) return;
			}
		} finally {
			nativeChange = previousChange;
		}
		const options = context.options();
		const left = differences(element, store.get(), settings);
		// Only an accepted controlled proposal needs time for the owner to render.
		apply(left.filter((setting) => rejected.has(setting) || options[setting] === undefined));
		clearTimeout(settleTimers.get(settings));
		settleTimers.delete(settings);
		if (!left.some((setting) => !rejected.has(setting) && options[setting] !== undefined)) return;
		const timer = setTimeout(() => {
			settleTimers.delete(settings);
			apply(settings);
		}, SETTLE_MS);
		settleTimers.set(settings, timer);
	};

	// Echoing the value being requested leaves that request in charge, as in createChange.
	// Reaffirming the previous value instead supersedes it without changing the other setting.
	function requestSound<Key extends SoundRequest["key"]>(
		key: Key,
		value: VideoPlayerState[Key],
		details: SoundDetails,
	): SoundRequest | undefined {
		const parent = activeRequest;
		if (parent?.key === key && Object.is(parent.value, value)) return;
		if (parent) parent.isSuperseded = true;
		cancelUnmute();
		const isSame = store.get()[key] === value;
		const expires = parent?.expires ?? Date.now() + SETTLE_MS;
		const isControlled = context.options()[key] !== undefined;
		// A callback can cap a keyboard request by calling setVolume again without the original event.
		const shouldKeepMuted =
			parent?.shouldKeepMuted ||
			(typeof value === "number" && details.reason === "shortcut" && value < store.get().volume);
		const request = {
			key,
			value,
			details,
			src: context.options().src,
			isSuperseded: false,
			shouldKeepMuted,
			expires,
			isControlled,
		};
		activeRequest = request;
		try {
			const isAccepted = change<"volume" | "muted">(key, value, details);
			if (request.isSuperseded || shouldKeepMuted || (!isAccepted && (!isSame || parent))) return;
			return request;
		} finally {
			activeRequest = parent;
		}
	}

	const setMuted = (muted: boolean, options?: VideoPlayerChangeOptions) => {
		followSound(requestSound("muted", muted, detailsOf(options)));
	};

	context.onDestroy(() => {
		if (activeRequest) activeRequest.isSuperseded = true;
		cancelUnmute();
		unsubscribe();
		clearSettleTimers();
	});

	return {
		handleRootBound: () => {
			hasMountedRoot = true;
			// Let the adapter deliver new options, including a possible source change, first.
			if (pendingUnmute) queueMicrotask(resumeUnmute);
		},
		setVolume: (volume: number, options?: VideoPlayerChangeOptions) => {
			const details = detailsOf(options);
			change("volume", volume, details);
			// Turning the volume up unmutes, as on a phone.
			if (volume > 0 && store.get().muted) change("muted", false, details);
		},
		setMuted,
		toggleMuted: (options?: VideoPlayerChangeOptions) => setMuted(!isSilent(store.get()), options),
		setPlaybackRate: (rate: number, options?: VideoPlayerChangeOptions) => {
			change("playbackRate", rate, detailsOf(options));
		},
		/** The element follows the settings until the returned function is called. */
		attach: (element: HTMLVideoElement) => {
			clearSettleTimers();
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
				// The pending unmute belongs to the player and source, which can outlive this element.
				element.removeEventListener("volumechange", handleElementChange);
				element.removeEventListener("ratechange", handleElementChange);
				if (video !== element) return;
				clearSettleTimers();
				video = null;
			};
		},
	};
}
