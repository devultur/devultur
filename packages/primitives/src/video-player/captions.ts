// Captions for the player: the WebVTT file of a track, its cue at a time, and that cue as plain text.
import { SESSION_HEADER } from "@devultur/core";
import type { CaptionTrack } from "../types";
import { parseVtt, type VttCue } from "../vtt-parser";

export interface CaptionAccess {
	token?: string;
	sessionSecret?: string;
}

// A relabelled track still represents the same file in this player. Keep that
// association outside the public track data and out of serialized snapshots.
const originalTracks = /* @__PURE__ */ new WeakMap<CaptionTrack, CaptionTrack>();

export const captionIdentity = (track: CaptionTrack) => originalTracks.get(track) ?? track;

export function relabelTrack(track: CaptionTrack, label: string): CaptionTrack {
	if (label === track.label) return track;
	const updated = { ...track, label };
	originalTracks.set(updated, captionIdentity(track));
	return updated;
}

function captionUrl(source: string, token?: string) {
	const [src] = source.split("#", 1);
	if (!token) return src;
	// Keep relative URLs and unrelated query bytes intact, including signed parameters.
	const query = src.indexOf("?");
	const path = query < 0 ? src : src.slice(0, query);
	const fields = query < 0 ? [] : src.slice(query + 1).split("&");
	const retained = fields.filter((field) => !new URLSearchParams(field).has("token"));
	return `${path}?${[...retained, `token=${encodeURIComponent(token)}`].join("&")}`;
}

/** Loads WebVTT. An explicit token replaces URL tokens. Only supply credentials for a trusted track URL. */
export async function fetchCaptionCues(track: CaptionTrack, access: CaptionAccess = {}): Promise<VttCue[]> {
	const url = captionUrl(track.src, access.token);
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
 * the next choice tries again, with the credentials of then. `access` gives what a track's request carries.
 */
export function createCueFiles(access: (track: CaptionTrack) => CaptionAccess) {
	const files = new Map<string, CueFile>();
	return {
		// The cache can still contain a pending file for a track that left the menu.
		invalidatePending(matches: (url: string) => boolean) {
			for (const [url, file] of files) {
				if (!file.cues && matches(url)) files.delete(url);
			}
		},
		hasLoaded: (track: CaptionTrack) => !!files.get(track.src)?.cues,
		fileFor(track: CaptionTrack): CueFile {
			const known = files.get(track.src);
			if (known) return known;
			const file: CueFile = { loading: fetchCaptionCues(track, access(track)) };
			file.loading.then(
				(cues) => {
					file.cues = cues;
				},
				() => {
					if (files.get(track.src) === file) files.delete(track.src);
				},
			);
			files.set(track.src, file);
			return file;
		},
	};
}

/** The cue showing at `time`, or null. */
export function cueAt(cues: readonly VttCue[], time: number): VttCue | null {
	return cues.find((cue) => time >= cue.start && time < cue.end) ?? null;
}

// The character references WebVTT text may hold, named and numeric, decoded in one pass: what one decodes to is
// never read as another (`&amp;lt;` is `&lt;`, `&#38;lt;` too).
const NAMED_REFERENCES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	nbsp: "\u00a0",
	lrm: "\u200e",
	rlm: "\u200f",
};
const REFERENCE = /&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|nbsp|lrm|rlm));/gi;

function decodeReferences(text: string): string {
	return text.replace(REFERENCE, (match, hex?: string, decimal?: string, name?: string) => {
		if (hex) return fromCodePoint(Number.parseInt(hex, 16), match);
		if (decimal) return fromCodePoint(Number(decimal), match);
		return NAMED_REFERENCES[(name ?? "").toLowerCase()] ?? match;
	});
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
