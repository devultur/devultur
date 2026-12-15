// The video player as a primitive: its state mirrors the <video> element, its api drives it, and each slot is a part
// an adapter renders (React today). Seek, volume and the menus are containers: an adapter puts its framework's slider
// or menu inside, bound to this state and api, so their keyboard, drag and ARIA come from ui-sdk.
import { createController, definePrimitive, isRTL } from "@ui-sdk/core";
import { type StoryboardCue, storyboardCueAt } from "../storyboard";
import { formatTime } from "../time";
import type { CaptionTrack, QualityLevel } from "../types";
import type { VideoPlayerLabels } from "../video-player-labels";
import type { VttCue } from "../vtt-parser";
import { createVideoPlayerApi, type VideoPlayerApi } from "./api";
import { cueAt, plainCueText } from "./captions";
import { clampVolume, initialState, isSilent, type VideoPlayerOptions, type VideoPlayerState } from "./state";

export type { VideoPlayerApi } from "./api";
export { IDLE_TIMEOUT_MS } from "./idle";
export type { ScrubGesture } from "./scrub";
export { SEEK_STEP_SECONDS, VOLUME_STEP } from "./shortcuts";
export {
	VIDEO_PLAYBACK_RATES,
	type VideoPlayerChangeDetails,
	type VideoPlayerChangeOptions,
	type VideoPlayerChangeReason,
	type VideoPlayerOptions,
	type VideoPlayerState,
} from "./state";

/**
 * The player's api, as a controller holds it: `getState` and `cuesFor` are undefined until the player is on the page,
 * and once it leaves.
 */
export type VideoPlayerController = Omit<VideoPlayerApi, "internal" | "getState" | "cuesFor"> & {
	getState: () => VideoPlayerState | undefined;
	cuesFor: (locale: string) => Promise<VttCue[]> | undefined;
};

/** A handle to drive a player from outside its parts. Pass it as the root's `controller`. */
export function createVideoPlayerController(): VideoPlayerController {
	return createController<VideoPlayerController>();
}

const flag = (isOn: boolean) => (isOn ? "" : undefined);
const ignore = () => {};
// ui-sdk's name for a press that keeps the focus where it is. The mouse event's only: a prevented `pointerdown` would
// skip the player's own wake and hide the press from the page's mouse events.
const holdFocus = (event: Event) => event.preventDefault();

type Labels = { labels: VideoPlayerLabels };
export type VideoPlayerQualityMenuState = Labels & { qualities: QualityLevel[]; quality: number };
export type VideoPlayerSpeedMenuState = Labels & { rates: number[]; playbackRate: number };
export type VideoPlayerCaptionsMenuState = Labels & { captions: CaptionTrack[]; caption: string | null };
export type VideoPlayerSeekState = {
	/** Where the video is, in seconds. */
	currentTime: number;
	/** Where the bar is dragged to, until the drag ends. */
	scrub: number | null;
	duration: number;
	/** How much is buffered ahead, 0–100. */
	buffered: number;
	label: string;
};
export type VideoPlayerSeekPreviewState = {
	/** The time under the pointer, in seconds. */
	time: number;
	/** Where it is along the seek bar, 0–1. */
	fraction: number;
	/** Its frame in the storyboard's sprite sheet. */
	frame: StoryboardCue | null;
	/** Whether its own player has started, as `data-started` on it: one nested in a player yet to start may have. */
	started: boolean;
};

const seekPreviewOf = (state: VideoPlayerState): VideoPlayerSeekPreviewState => {
	const time = state.preview ?? 0;
	const fraction = Number.isFinite(state.duration) && state.duration > 0 ? time / state.duration : 0;
	const frame = state.preview === null ? null : storyboardCueAt(state.storyboard, time);
	return { time, fraction, frame, started: state.started };
};

// The preview's frame and place, as CSS variables: every adapter's markup gets them, and styles.css draws the frame.
// Written with `setProperty`, not ui-sdk's `live()`: its `style` splits on ";", which a sprite's URL may hold.
function writePreview(el: HTMLElement, { fraction, frame }: VideoPlayerSeekPreviewState) {
	const horizontal = isRTL(el.closest('[data-slot="video-player-seek"]') ?? el) ? 1 - fraction : fraction;
	el.style.setProperty("--dvltr-preview-x", `${horizontal * 100}%`);
	if (!frame) return;
	el.style.setProperty("--dvltr-preview-image", `url(${JSON.stringify(frame.url)})`);
	el.style.setProperty("--dvltr-preview-position", `${-frame.x}px ${-frame.y}px`);
	el.style.setProperty("--dvltr-preview-width", `${frame.width}px`);
	el.style.setProperty("--dvltr-preview-height", `${frame.height}px`);
}

const activeCueText = (state: VideoPlayerState) => {
	if (!state.caption) return null;
	const cue = cueAt(state.cues, state.currentTime);
	return cue ? plainCueText(cue.text) : null;
};

// Pure: an app that imports something else from this package, like `formatTime`, leaves the primitive out.
export const videoPlayer = /* @__PURE__ */ definePrimitive({
	name: "video-player",
	options: {
		src: "string",
		token: "string",
		sessionSecret: "string",
		initialTime: "number",
		progressInterval: "number",
		captions: "value",
		caption: "value",
		defaultCaption: "string",
		onCaptionChange: "callback",
		playbackRates: "value",
		volume: "number",
		defaultVolume: "number",
		onVolumeChange: "callback",
		muted: "boolean",
		defaultMuted: "boolean",
		onMutedChange: "callback",
		playbackRate: "number",
		defaultPlaybackRate: "number",
		onPlaybackRateChange: "callback",
		storyboard: "string",
		metrics: "boolean",
		labels: "value",
		controller: "value",
		onError: "callback",
		onEnded: "callback",
		onProgress: "callback",
	},
	// The options control volume, muted, playbackRate and caption. The rest is here for an agent's snapshot, which the
	// bridge reads from `controlled`.
	controlled: [
		"playing",
		"currentTime",
		"duration",
		"volume",
		"muted",
		"playbackRate",
		"quality",
		"caption",
		"fullscreen",
	],
	state: (options: VideoPlayerOptions) => initialState(options),
	sync: (options) => ({
		...(options.volume !== undefined && { volume: clampVolume(options.volume) }),
		...(options.muted !== undefined && { muted: options.muted }),
		...(options.playbackRate !== undefined && { playbackRate: options.playbackRate }),
		...(options.caption !== undefined && { caption: options.caption }),
	}),
	live: ["currentTime", "scrub", "buffered", "preview"],
	api: (context): VideoPlayerApi => createVideoPlayerApi(context),
	slots: (slot) => ({
		root: slot<object, VideoPlayerState>({
			role: "group",
			state: (state) => state,
			attrs: (state) => ({
				"aria-label": state.labels.player,
				// Focusable, so its keyboard shortcuts work once it's clicked or tabbed to.
				tabindex: "0",
				"data-playing": flag(state.playing),
				"data-paused": flag(!state.playing),
				"data-started": flag(state.started),
				"data-idle": flag(state.idle),
				"data-muted": flag(isSilent(state)),
				"data-captions": flag(state.caption !== null),
				"data-fullscreen": flag(state.fullscreen),
				"data-error": flag(state.playbackError !== null),
			}),
			on: {
				keydown: (event, { api }) => api.internal.handleKey(event),
				pointermove: (_event, { api }) => api.internal.wake(),
				pointerdown: (_event, { api }) => api.internal.wake(),
				// A finger lifting off the screen leaves too, after every tap: only a mouse or a pen moving away hides
				// the controls at once; on touch they hide after the timeout.
				pointerleave: (event, { api }) => {
					if (event.pointerType !== "touch") api.internal.sleep();
				},
				focusin: (_event, { api }) => api.internal.wake(),
			},
			bind: (el, { api }) => api.internal.attachRoot(el),
		}),
		video: slot({
			// Out of the tab order, where some browsers put a media element: the player's keys and controls drive it.
			attrs: () => ({ tabindex: "-1" }),
			on: {
				// A press leaves the video unfocused, as ui-sdk's parts keep focus where it belongs on a press, and the
				// click gives it to the player: its keys work, and a key press doesn't light up the video as focused,
				// which would hold the controls in sight.
				mousedown: holdFocus,
				click: (_event, { api }) => {
					api.internal.focus();
					api.togglePlay();
				},
			},
			bind: (el, { api }) => {
				// Plays inline on iOS instead of going fullscreen. Set here: each framework spells the attribute its
				// own way (React's `playsInline`), the DOM takes this one everywhere.
				el.setAttribute("playsinline", "");
				return api.internal.attachVideo(el as HTMLVideoElement);
			},
		}),
		caption: slot<{ text?: boolean }, { text: string }>({
			// `text` writes the cue into the element, for adapters that don't render the state themselves.
			props: { text: "boolean" },
			// A cue that clears the screen (only `&nbsp;`) shows nothing, not an empty box.
			present: (state) => Boolean(activeCueText(state)?.trim()),
			state: (state) => ({ text: activeCueText(state) ?? "" }),
			bind: (el, { props, store }) => {
				if (!props.text) return;
				const write = () => {
					const text = activeCueText(store.get()) ?? "";
					if (el.textContent !== text) el.textContent = text;
				};
				write();
				return store.subscribe(write);
			},
		}),
		controls: slot({
			role: "group",
			// Its own part each, as ui-sdk's toolbar groups: a layout can have more than one (a title bar), each measured.
			props: { id: "id" },
			attrs: (state) => ({ "aria-label": state.labels.controls, "data-idle": flag(state.idle) }),
			bind: (el, { api }) => api.internal.attachControls(el),
		}),
		// Native buttons: no role or focus to add. Each names the player's key that does the same.
		play: slot<object, { playing: boolean }>({
			press: ({ api }) => api.togglePlay(),
			state: (state) => ({ playing: state.playing }),
			attrs: (state) => ({
				type: "button",
				"aria-label": state.playing ? state.labels.pause : state.labels.play,
				"aria-keyshortcuts": "K",
				"data-playing": flag(state.playing),
			}),
		}),
		// Over the video until the source first plays: a wide target for the pointer. The controls' play button is the
		// one keyboards and screen readers use, so this one is out of both, and hands the focus to the player.
		"big-play": slot({
			present: (state) => !state.started,
			press: ({ api }) => {
				api.internal.focus();
				// A play the browser refuses leaves the video paused, which the state already shows.
				api.play()?.catch(ignore);
			},
			attrs: () => ({ type: "button", tabindex: "-1", "aria-hidden": "true" }),
			// A press released off it doesn't leave the focus on it either.
			on: { mousedown: holdFocus },
			// Playing from elsewhere (K, a controller) takes it away, maybe with the focus a script gave it.
			bind: (el, part) => part.api.internal.recovery.bind(el, part),
		}),
		mute: slot<object, { muted: boolean }>({
			press: ({ api }, event) => api.toggleMuted({ reason: "press", event }),
			state: (state) => ({ muted: isSilent(state) }),
			attrs: (state) => ({
				type: "button",
				"aria-label": isSilent(state) ? state.labels.unmute : state.labels.mute,
				"aria-keyshortcuts": "M",
				"data-muted": flag(isSilent(state)),
			}),
		}),
		fullscreen: slot<object, { fullscreen: boolean }>({
			// A request the browser refuses (no user gesture, a policy) leaves the state as it was.
			press: ({ api }) => api.toggleFullscreen()?.catch(ignore),
			state: (state) => ({ fullscreen: state.fullscreen }),
			attrs: (state) => ({
				type: "button",
				"aria-label": state.fullscreen ? state.labels.exitFullscreen : state.labels.fullscreen,
				"aria-keyshortcuts": "F",
				"data-fullscreen": flag(state.fullscreen),
			}),
		}),
		// While the seek bar is dragged, the time it's dragged to.
		time: slot<object, { currentTime: number; duration: number }>({
			state: (state) => ({ currentTime: state.scrub ?? state.currentTime, duration: state.duration }),
		}),
		seek: slot<object, VideoPlayerSeekState>({
			on: {
				pointermove: (event, { api, el, store }) => {
					// Nothing to preview: no layout read on every move.
					if (store.get().storyboard.length === 0) return;
					const bar = el?.getBoundingClientRect();
					if (!el || !bar || bar.width <= 0) return;
					const fraction = (event.clientX - bar.left) / bar.width;
					api.internal.preview(Math.min(1, Math.max(0, isRTL(el) ? 1 - fraction : fraction)));
				},
				pointerleave: (_event, { api }) => api.internal.preview(null),
			},
			state: (state) => ({
				currentTime: state.currentTime,
				scrub: state.scrub,
				duration: state.duration,
				buffered: state.buffered,
				label: state.labels.seek,
			}),
		}),
		"seek-preview": slot<{ text?: boolean }, VideoPlayerSeekPreviewState>({
			// `text` writes the time into the element, for adapters that don't render the state themselves.
			props: { text: "boolean" },
			present: (state) => seekPreviewOf(state).frame !== null,
			state: seekPreviewOf,
			attrs: (preview) => ({ "aria-hidden": "true", "data-started": flag(preview.started) }),
			bind: (el, { props, store }) => {
				const write = () => {
					const state = store.get();
					// The pointer just left: the element goes away as it is, without a last "0:00".
					if (state.preview === null) return;
					const preview = seekPreviewOf(state);
					writePreview(el, preview);
					const text = formatTime(preview.time);
					// Only a new time touches the DOM: a pointer moving within the same second writes nothing.
					if (props.text && el.textContent !== text) el.textContent = text;
				};
				write();
				return store.subscribe(write);
			},
		}),
		volume: slot<object, { volume: number; muted: boolean; label: string }>({
			state: (state) => ({ volume: state.volume, muted: state.muted, label: state.labels.volume }),
		}),
		"quality-menu": slot<object, VideoPlayerQualityMenuState>({
			present: (state) => state.qualities.length > 1,
			state: (state) => ({ qualities: state.qualities, quality: state.quality, labels: state.labels }),
		}),
		"speed-menu": slot<object, VideoPlayerSpeedMenuState>({
			state: (state) => ({ rates: state.rates, playbackRate: state.playbackRate, labels: state.labels }),
		}),
		"captions-menu": slot<object, VideoPlayerCaptionsMenuState>({
			present: (state) => state.captions.length > 0,
			state: (state) => ({ captions: state.captions, caption: state.caption, labels: state.labels }),
		}),
	}),
	agent: {
		actions: [
			"play",
			"pause",
			"seek",
			"setVolume",
			"setMuted",
			"setPlaybackRate",
			"setQuality",
			"setCaption",
			"setFullscreen",
		],
	},
});
