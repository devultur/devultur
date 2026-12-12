// Captions for the player: the WebVTT file of a track, its cue at a time, and that cue as plain text.
import { SESSION_HEADER } from "@devultur/core";
import type { CaptionTrack } from "../types";
import { parseVtt, type VttCue } from "../vtt-parser";

interface CaptionAccess {
	token?: string;
	sessionSecret?: string;
}

/** Loads and parses a track's WebVTT. The token goes in the URL (`?token=`), like the delivery route takes it. */
export async function fetchCaptionCues(track: CaptionTrack, access: CaptionAccess): Promise<VttCue[]> {
	const separator = track.src.includes("?") ? "&" : "?";
	const url = access.token ? `${track.src}${separator}token=${encodeURIComponent(access.token)}` : track.src;
	const headers = access.sessionSecret ? { [SESSION_HEADER]: access.sessionSecret } : undefined;
	const response = await fetch(url, { headers });
	if (!response.ok) throw new Error(`Captions ${track.locale} failed to load: HTTP ${response.status}`);
	return parseVtt(await response.text());
}

/** A track's file: loading, then its cues once they arrive. */
export interface CueFile {
	loading: Promise<VttCue[]>;
	cues?: VttCue[];
}

/**
 * Each track's file, downloaded once per player: choosing a track again, even mid-download, reuses it. A failed
 * download is forgotten, so the next choice tries again; `reset` forgets them all (new tracks or a new token).
 */
export function createCueFiles(access: () => CaptionAccess) {
	let files = new Map<string, CueFile>();
	return {
		fileFor(track: CaptionTrack): CueFile {
			const known = files.get(track.locale);
			if (known) return known;
			const owner = files;
			const file: CueFile = { loading: fetchCaptionCues(track, access()) };
			file.loading.then(
				(cues) => {
					file.cues = cues;
				},
				() => owner.delete(track.locale),
			);
			files.set(track.locale, file);
			return file;
		},
		reset() {
			files = new Map();
		},
	};
}

/** The cue showing at `time`, or null. */
export function cueAt(cues: readonly VttCue[], time: number): VttCue | null {
	return cues.find((cue) => time >= cue.start && time < cue.end) ?? null;
}

/** A cue's text without WebVTT tags (`<v Ana>`, `<i>`, timestamps), its lines kept. Never parsed as HTML. */
export function plainCueText(text: string): string {
	return text.replace(/<[^>]*>/g, "").trim();
}
