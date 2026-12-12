// Loads a storyboard for the seek bar's previews: its WebVTT, then, with a session secret, each sprite sheet as a blob
// (an image or a CSS background can't send the session header). A failure leaves the previews out, never playback.
import { SESSION_HEADER } from "@devultur/core";
import { parseStoryboardVtt, type StoryboardCue, withStoryboardToken } from "../storyboard";

interface StoryboardAccess {
	token?: string;
	sessionSecret?: string;
}

export interface LoadedStoryboard {
	cues: StoryboardCue[];
	/** Frees the sprite sheets' blob URLs, if any. */
	release: () => void;
}

const sessionHeaders = (sessionSecret: string | undefined) =>
	sessionSecret ? { [SESSION_HEADER]: sessionSecret } : undefined;

async function withBlobSheets(cues: StoryboardCue[], sessionSecret: string, blobUrls: string[]) {
	const sheets = [...new Set(cues.map((cue) => cue.url))];
	const resolved = new Map<string, string>();
	await Promise.all(
		sheets.map(async (sheetUrl) => {
			const response = await fetch(sheetUrl, { headers: sessionHeaders(sessionSecret) });
			if (!response.ok) throw new Error(`Storyboard sprite failed to load: HTTP ${response.status}`);
			const blobUrl = URL.createObjectURL(await response.blob());
			blobUrls.push(blobUrl);
			resolved.set(sheetUrl, blobUrl);
		}),
	);
	return cues.map((cue) => ({ ...cue, url: resolved.get(cue.url) ?? cue.url }));
}

/** Loads the storyboard at `src` (`buildStoryboardUrl` from `@devultur/core`); the token goes in its URL. */
export async function loadStoryboard(
	src: string,
	{ token, sessionSecret }: StoryboardAccess,
): Promise<LoadedStoryboard> {
	const vttUrl = new URL(withStoryboardToken(src, token), location.href).toString();
	const response = await fetch(vttUrl, { headers: sessionHeaders(sessionSecret) });
	if (!response.ok) throw new Error(`Storyboard failed to load: HTTP ${response.status}`);
	const cues = parseStoryboardVtt(await response.text(), vttUrl);
	const blobUrls: string[] = [];
	const release = () => {
		for (const blobUrl of blobUrls.splice(0)) URL.revokeObjectURL(blobUrl);
	};
	try {
		return { cues: sessionSecret ? await withBlobSheets(cues, sessionSecret, blobUrls) : cues, release };
	} catch (error) {
		release();
		throw error;
	}
}
