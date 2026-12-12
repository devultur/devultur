// Loads a storyboard for the seek bar's previews: its WebVTT, then, with a session secret, each sprite sheet on the
// storyboard's own origin as a blob (an image or a CSS background can't send the session header). A failure leaves the
// previews out, never playback.
import { SESSION_HEADER } from "@devultur/core";
import { parseStoryboardVtt, type StoryboardCue, withStoryboardToken } from "../storyboard";

export interface LoadStoryboardOptions {
	token?: string;
	sessionSecret?: string;
	/** Aborting it stops the requests still running, and the load rejects. */
	signal?: AbortSignal;
}

export interface LoadedStoryboard {
	cues: StoryboardCue[];
	/** Frees the sprite sheets' blob URLs, if any. */
	release: () => void;
}

// The blob URLs of one load. A sheet that arrives after `release` (another sheet failed, or the player went away) is
// freed at once.
function createBlobUrls() {
	const urls: string[] = [];
	let isReleased = false;
	return {
		keep: (blob: Blob) => {
			const url = URL.createObjectURL(blob);
			if (isReleased) URL.revokeObjectURL(url);
			else urls.push(url);
			return url;
		},
		release: () => {
			isReleased = true;
			for (const url of urls.splice(0)) URL.revokeObjectURL(url);
		},
	};
}

type BlobUrls = ReturnType<typeof createBlobUrls>;

interface SheetsRequest {
	vttUrl: string;
	sessionSecret: string;
	signal?: AbortSignal;
	blobs: BlobUrls;
}

async function sheetsAsBlobs(cues: StoryboardCue[], { vttUrl, sessionSecret, signal, blobs }: SheetsRequest) {
	// One sheet failing fails the load: the others stop too, as they do when the caller aborts.
	const sheetsRequest = new AbortController();
	const stopSheets = () => sheetsRequest.abort();
	signal?.addEventListener("abort", stopSheets, { once: true });
	if (signal?.aborted) stopSheets();
	const storyboardOrigin = new URL(vttUrl).origin;
	// Only the storyboard's own origin gets the secret: a sheet elsewhere keeps its URL.
	const sheets = [...new Set(cues.map((cue) => cue.url))].filter((url) => new URL(url).origin === storyboardOrigin);
	const resolved = new Map<string, string>();
	try {
		await Promise.all(
			sheets.map(async (sheetUrl) => {
				const headers = { [SESSION_HEADER]: sessionSecret };
				const response = await fetch(sheetUrl, { headers, signal: sheetsRequest.signal });
				if (!response.ok) throw new Error(`Storyboard sprite failed to load: HTTP ${response.status}`);
				resolved.set(sheetUrl, blobs.keep(await response.blob()));
			}),
		);
	} catch (error) {
		stopSheets();
		throw error;
	} finally {
		signal?.removeEventListener("abort", stopSheets);
	}
	return cues.map((cue) => ({ ...cue, url: resolved.get(cue.url) ?? cue.url }));
}

/** Loads the storyboard at `src` (`buildStoryboardUrl` from `@devultur/core`); the token goes in its URL. */
export async function loadStoryboard(
	src: string,
	{ token, sessionSecret, signal }: LoadStoryboardOptions = {},
): Promise<LoadedStoryboard> {
	const vttUrl = new URL(withStoryboardToken(src, token), location.href).toString();
	const headers = sessionSecret ? { [SESSION_HEADER]: sessionSecret } : undefined;
	const response = await fetch(vttUrl, { headers, signal });
	if (!response.ok) throw new Error(`Storyboard failed to load: HTTP ${response.status}`);
	const cues = parseStoryboardVtt(await response.text(), vttUrl);
	const blobs = createBlobUrls();
	try {
		return {
			cues: sessionSecret ? await sheetsAsBlobs(cues, { vttUrl, sessionSecret, signal, blobs }) : cues,
			release: blobs.release,
		};
	} catch (error) {
		blobs.release();
		throw error;
	}
}
