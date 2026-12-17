// The video player as a primitive: its state mirrors the <video> element, its api drives it, and each slot is a part
// an adapter renders (React today). Seek and volume are containers: an adapter puts its framework's slider inside,
// bound to this state and api, so their keyboard, drag and ARIA come from the slider.
import { createController, definePrimitive } from "@ui-sdk/core";
import { createVideoPlayerApi, isSilent, type VideoPlayerApi } from "./api";
import { initialState, type VideoPlayerOptions, type VideoPlayerState } from "./state";

export type { VideoPlayerApi } from "./api";
export { VIDEO_PLAYBACK_RATES, type VideoPlayerOptions, type VideoPlayerState } from "./state";

export type VideoPlayerController = Omit<VideoPlayerApi, "internal">;

/** A handle to drive a player from outside its parts. Pass it as the root's `controller`. */
export function createVideoPlayerController(): VideoPlayerController {
	return createController<VideoPlayerController>();
}

const flag = (isOn: boolean) => (isOn ? "" : undefined);
const ignore = () => {};

// Pure: an app that imports something else from this package, like `formatTime`, leaves the primitive out.
export const videoPlayer = /* @__PURE__ */ definePrimitive({
	name: "video-player",
	options: {
		src: "string",
		token: "string",
		sessionSecret: "string",
		initialTime: "number",
		progressInterval: "number",
		labels: "value",
		controller: "value",
		onError: "callback",
		onEnded: "callback",
		onProgress: "callback",
	},
	// The state an agent's snapshot shows (the bridge reads `controlled`; no option controls these).
	controlled: ["playing", "currentTime", "duration", "volume", "muted", "playbackRate", "quality", "fullscreen"],
	state: (options: VideoPlayerOptions) => initialState(options),
	live: ["currentTime", "buffered"],
	api: (context): VideoPlayerApi => createVideoPlayerApi(context),
	slots: (slot) => ({
		root: slot<object, VideoPlayerState>({
			role: "group",
			state: (state) => state,
			attrs: (state) => ({
				"aria-label": state.labels.player,
				"data-playing": flag(state.playing),
				"data-paused": flag(!state.playing),
				"data-muted": flag(isSilent(state)),
				"data-fullscreen": flag(state.fullscreen),
				"data-error": flag(state.error !== null),
			}),
			bind: (el, { api }) => api.internal.attachRoot(el),
		}),
		video: slot({
			bind: (el, { api }) => {
				// Plays inline on iOS instead of going fullscreen. Set here: each framework spells the attribute its
				// own way (React's `playsInline`), the DOM takes this one everywhere.
				el.setAttribute("playsinline", "");
				return api.internal.attachVideo(el as HTMLVideoElement);
			},
		}),
		controls: slot({
			role: "group",
			attrs: (state) => ({ "aria-label": state.labels.controls }),
		}),
		play: slot<object, { playing: boolean }>({
			role: "button",
			focus: "native",
			press: ({ api }) => api.togglePlay(),
			state: (state) => ({ playing: state.playing }),
			attrs: (state) => ({
				type: "button",
				"aria-label": state.playing ? state.labels.pause : state.labels.play,
				"data-playing": flag(state.playing),
			}),
		}),
		mute: slot<object, { muted: boolean }>({
			role: "button",
			focus: "native",
			press: ({ api }) => api.toggleMuted(),
			state: (state) => ({ muted: isSilent(state) }),
			attrs: (state) => ({
				type: "button",
				"aria-label": isSilent(state) ? state.labels.unmute : state.labels.mute,
				"data-muted": flag(isSilent(state)),
			}),
		}),
		fullscreen: slot<object, { fullscreen: boolean }>({
			role: "button",
			focus: "native",
			// A request the browser refuses (no user gesture, a policy) leaves the state as it was.
			press: ({ api }) => api.toggleFullscreen()?.catch(ignore),
			state: (state) => ({ fullscreen: state.fullscreen }),
			attrs: (state) => ({
				type: "button",
				"aria-label": state.fullscreen ? state.labels.exitFullscreen : state.labels.fullscreen,
				"data-fullscreen": flag(state.fullscreen),
			}),
		}),
		time: slot<object, { currentTime: number; duration: number }>({
			state: (state) => ({ currentTime: state.currentTime, duration: state.duration }),
		}),
		seek: slot<object, { currentTime: number; duration: number; buffered: number; label: string }>({
			state: (state) => ({
				currentTime: state.currentTime,
				duration: state.duration,
				buffered: state.buffered,
				label: state.labels.seek,
			}),
		}),
		volume: slot<object, { volume: number; muted: boolean; label: string }>({
			state: (state) => ({ volume: state.volume, muted: state.muted, label: state.labels.volume }),
		}),
	}),
	agent: {
		actions: ["play", "pause", "seek", "setVolume", "setMuted", "setPlaybackRate", "setQuality", "setFullscreen"],
	},
});
