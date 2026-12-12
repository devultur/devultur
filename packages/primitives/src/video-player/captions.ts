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
 * Each track's file, downloaded once per player and kept by its URL: choosing a track again, even mid-download, or
 * getting the same tracks again reuses it, and a track whose URL changes loads anew. A failed download is forgotten, so
 * the next choice tries again; `reset` forgets them all (new credentials).
 */
export function createCueFiles(access: () => CaptionAccess) {
	let files = new Map<string, CueFile>();
	return {
		fileFor(track: CaptionTrack): CueFile {
			const known = files.get(track.src);
			if (known) return known;
			const owner = files;
			const file: CueFile = { loading: fetchCaptionCues(track, access()) };
			file.loading.then(
				(cues) => {
					file.cues = cues;
				},
				() => owner.delete(track.src),
			);
			files.set(track.src, file);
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

// The character references WebVTT text may hold, and numeric ones. `&amp;` goes last, so `&amp;lt;` stays `&lt;`.
const NAMED_REFERENCES: Record<string, string> = { lt: "<", gt: ">", nbsp: "\u00a0", lrm: "\u200e", rlm: "\u200f" };

function decodeReferences(text: string): string {
	return text
		.replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => fromCodePoint(Number.parseInt(hex, 16), match))
		.replace(/&#(\d+);/g, (match, decimal: string) => fromCodePoint(Number(decimal), match))
		.replace(/&(lt|gt|nbsp|lrm|rlm);/g, (_match, name: string) => NAMED_REFERENCES[name] ?? "")
		.replace(/&amp;/g, "&");
}

function fromCodePoint(codePoint: number, fallback: string): string {
	return codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : fallback;
}

/**
 * A cue's text without WebVTT tags (`<v Ana>`, `<i>`, timestamps) and with its character references decoded (`&amp;`
 * is `&`), its lines kept. For text content only: never parse it as HTML.
 */
export function plainCueText(text: string): string {
	return decodeReferences(text.replace(/<[^>]*>/g, "")).trim();
}
