// What the transcript primitive takes and keeps.

import { plainCueText } from "../video-player/captions";
import type { VideoPlayerController } from "../video-player/video-player";
import type { VttCue } from "../vtt-parser";
import type { TranscriptController } from "./transcript";

export interface TranscriptLabels {
	/** Accessible name of the transcript. */
	transcript: string;
}

export const defaultTranscriptLabels: TranscriptLabels = { transcript: "Transcript" };

export interface TranscriptOptions {
	/**
	 * The player it follows (`createVideoPlayerController()`, passed to the player too): its time picks the line
	 * playing, its captions give the lines, and choosing a line seeks it.
	 */
	player?: VideoPlayerController;
	/**
	 * Whose captions it shows. Default: the ones the player shows, else the ones it showed last, else its first
	 * track.
	 */
	locale?: string;
	/** Without a player: the lines it shows, … */
	cues?: VttCue[];
	/** … the time that picks the line playing, … */
	currentTime?: number;
	/** … and what choosing a line does, with its start in seconds. With a player, after the player seeks. */
	onSeek?: (seconds: number) => void;
	labels?: Partial<TranscriptLabels>;
	/** Drives it from outside its parts: `createTranscriptController()`. */
	controller?: TranscriptController;
}

export interface TranscriptState {
	/** The lines, in order. */
	cues: VttCue[];
	/** The index of the line playing now, or -1. */
	active: number;
	/** Whose captions the lines are, once known. */
	locale: string | null;
	/** Their file is loading. */
	isLoading: boolean;
	/** The line that holds the list's one Tab stop once focus has been in it, by index as text; null before. */
	focused: string | null;
	labels: TranscriptLabels;
}

/** What a line's part renders from. */
export interface TranscriptCueState {
	index: number;
	/** In seconds. */
	start: number;
	end: number;
	/** The line as plain text: markup removed, character references decoded. */
	text: string;
	/** Its start, formatted (`1:05`). */
	time: string;
	isActive: boolean;
}

/** The line playing at `time`, or -1. Of lines that overlap, the one that started last. */
export function lineAt(cues: readonly VttCue[], time: number): number {
	for (let index = cues.length - 1; index >= 0; index--) {
		const cue = cues[index];
		if (cue && time >= cue.start && time < cue.end) return index;
	}
	return -1;
}

export const resolveTranscriptLabels = (labels?: Partial<TranscriptLabels>): TranscriptLabels => ({
	...defaultTranscriptLabels,
	...labels,
});

export const initialTranscriptState = (options: TranscriptOptions): TranscriptState => ({
	cues: options.player ? [] : (options.cues ?? []),
	active: options.player ? -1 : lineAt(options.cues ?? [], options.currentTime ?? 0),
	locale: null,
	isLoading: false,
	focused: null,
	labels: resolveTranscriptLabels(options.labels),
});

export const plainLine = (cue: VttCue) => plainCueText(cue.text);
