"use client";

// The transcript as parts: `@devultur/primitives`' transcript rendered in React. Link it to a player with the same
// controller (`createVideoPlayerController()`) on both, anywhere on the page, or give it the lines and time yourself.
// Style it by `data-slot` and `data-active`, or with `className` and `render`.
import { useLayoutEffect, useSyncExternalStore } from "react";
import {
	type TranscriptCueState,
	type TranscriptOptions,
	type TranscriptState,
	transcript,
} from "@devultur/primitives";
import { type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";

// The transcript's options win over the <div>'s props of the same name.
export type TranscriptProps = TranscriptOptions & Omit<PartProps<"div", TranscriptState>, keyof TranscriptOptions>;

const everyLine = ({ cues }: TranscriptState) =>
	cues.map((_cue, index) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a line is its index, the part's `value`, as in the primitive.
		<TranscriptCue key={index} value={index} />
	));

/**
 * The transcript's root: a scrolling list of the lines, the one playing kept in view. Renders a `TranscriptCue` per
 * line; `children` as a function of its state (`{ cues, active, locale, isLoading }`) replaces them.
 */
function Transcript({
	player,
	locale,
	cues,
	currentTime,
	onSeek,
	labels,
	controller,
	children,
	...props
}: TranscriptProps) {
	const handle = usePrimitive(transcript, { player, locale, cues, currentTime, onSeek, labels, controller });
	const root = usePart(handle, "root", {}, { ...props, children: children ?? everyLine }, "div");
	// The same cue array can have different React keys in each locale. Both
	// values must match the committed list before the primitive restores focus.
	const { api, instance } = handle;
	const rendered = useSyncExternalStore(
		instance.subscribe,
		() => instance.get().cues,
		() => handle.state.cues,
	);
	const renderedLocale = useSyncExternalStore(
		instance.subscribe,
		() => instance.get().locale,
		() => handle.state.locale,
	);
	useLayoutEffect(() => api.internal.waitForRender(), [api]);
	useLayoutEffect(() => {
		api.internal.linesRendered(rendered, renderedLocale);
	}, [api, rendered, renderedLocale]);
	return root;
}

const lineContent = ({ time, text }: TranscriptCueState) => (
	<>
		<span data-name="transcript-time">{time}</span> <span data-name="transcript-text">{text}</span>
	</>
);

type TranscriptCueProps = { value: number } & PartProps<"button", TranscriptCueState>;

/**
 * Line `value` (0 is the first), a button that seeks to it. Shows its start and text; `children` as a function of
 * `{ index, start, end, text, time, isActive }` replaces them.
 */
function TranscriptCue({ value, children, ...props }: TranscriptCueProps) {
	return usePart(transcript, "cue", { value }, { ...props, children: children ?? lineContent }, "button");
}

export {
	type CaptionAccess,
	createTranscriptController,
	defaultTranscriptLabels,
	FOLLOW_PAUSE_MS,
	fetchCaptionCues,
	type TranscriptController,
	type TranscriptCueState,
	type TranscriptLabels,
	type TranscriptOptions,
	type TranscriptState,
} from "@devultur/primitives";
export { Transcript, TranscriptCue };
