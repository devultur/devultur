// A transcript as a primitive: the lines of a video's captions, the one playing marked and kept in view, each a button
// that seeks to it. It follows a player through its controller, or the time and lines it's given.
import { createController, definePrimitive, selects } from "@ui-sdk/core";
import { formatTime } from "../time";
import { createTranscriptApi, type TranscriptApi } from "./api";
import {
	initialTranscriptState,
	plainLine,
	type TranscriptCueState,
	type TranscriptOptions,
	type TranscriptState,
} from "./state";

export type { TranscriptApi } from "./api";
export { FOLLOW_PAUSE_MS } from "./scroll";
export {
	defaultTranscriptLabels,
	type TranscriptCueState,
	type TranscriptLabels,
	type TranscriptOptions,
	type TranscriptState,
} from "./state";

export type TranscriptController = Omit<TranscriptApi, "internal">;

/** A handle to drive a transcript from outside its parts. Pass it as the root's `controller`. */
export function createTranscriptController(): TranscriptController {
	return createController<TranscriptController>();
}

const flag = (isOn: boolean) => (isOn ? "" : undefined);

const cueStateOf = (state: TranscriptState, index: number): TranscriptCueState => {
	const cue = state.cues[index];
	return {
		index,
		start: cue?.start ?? 0,
		end: cue?.end ?? 0,
		text: cue ? plainLine(cue) : "",
		time: formatTime(cue?.start ?? 0),
		isActive: index === state.active,
	};
};

// Pure: an app that imports something else from this package leaves the primitive out.
export const transcript = /* @__PURE__ */ definePrimitive({
	name: "transcript",
	options: {
		player: "value",
		locale: "string",
		cues: "value",
		currentTime: "number",
		onSeek: "callback",
		labels: "value",
		controller: "value",
	},
	// What an agent's snapshot shows: the line playing. The lines are its items (`agent.items`), listed as the bridge
	// lists items, so an hour of captions doesn't fill every snapshot.
	controlled: ["active"],
	state: (options: TranscriptOptions) => initialTranscriptState(options),
	api: (context): TranscriptApi => createTranscriptApi(context),
	slots: (slot) => ({
		// A list of the lines to choose from, the one playing selected: a listbox, one Tab stop, arrows between lines.
		root: slot<object, TranscriptState>({
			role: "listbox",
			focus: { none: "its lines take focus, one at a time" },
			keys: { none: "its lines handle the arrows" },
			state: (state) => state,
			attrs: (state) => ({
				// Firefox makes a scrollable container a tab stop unless it opts out.
				tabindex: "-1",
				"aria-label": state.labels.transcript,
				"aria-busy": state.isLoading ? "true" : undefined,
				"data-loading": flag(state.isLoading),
			}),
			// The viewer reading on their own: the line playing doesn't pull the view away for a while. A press covers
			// dragging the scrollbar; wheel and touch scrolling are held from `attachRoot`, with passive listeners.
			on: {
				pointerdown: (_event, { api }) => api.internal.hold(),
				keydown: (_event, { api }) => api.internal.hold(),
				focusin: (_event, { api }) => api.internal.hold(),
			},
			bind: (el, { api }) => api.internal.attachRoot(el),
		}),
		cue: slot<{ value: number }, TranscriptCueState>({
			props: { value: "number" },
			role: "option",
			focus: "roving",
			keys: ["ArrowUp", "ArrowDown", "Home", "End"],
			// A new line playing renders the two lines it moves between, not all of them.
			selects: selects({
				active: ({ props }) => [props.value],
				focused: ({ key }) => [key, null],
			}),
			press: ({ api, props }) => api.internal.choose(props.value),
			state: (state, { props }) => cueStateOf(state, props.value),
			attrs: (state, part) => ({
				type: "button",
				tabindex: part.api.internal.roving.tabIndex(state, part),
				"aria-selected": String(part.props.value === state.active),
				"data-active": flag(part.props.value === state.active),
			}),
			on: { keydown: (event, { el, api }) => el && api.internal.roving.keydown(event as KeyboardEvent, el) },
			bind: (el, part) => {
				const leaveRoving = part.api.internal.roving.bind(el, part);
				const leaveRecovery = part.api.internal.recovery.bind(el, part);
				return () => {
					leaveRoving();
					leaveRecovery();
				};
			},
		}),
	}),
	agent: { actions: ["seekToCue"], items: (api) => api.internal.items() },
});
