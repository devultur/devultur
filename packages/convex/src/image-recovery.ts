// Pure client-side delivery error recovery logic (no React) → testable in node.
import type { MediaSession } from "./media-session";

/** True if a delivery 401 carries `code: "session_mismatch"` (L3 binding): the token is valid but the
 *  fingerprint doesn't match the request (the session secret changed). Reads the body defensively (it may
 *  not be JSON). Used by the fetching paths (video, captions, private `<Image>`) to re-issue and retry. */
export async function isSessionMismatch(response: Response): Promise<boolean> {
	try {
		const data = (await response.clone().json()) as { code?: string };
		return data.code === "session_mismatch";
	} catch {
		return false;
	}
}

/**
 * The token to retry with after the delivery answered 401, or `null` when no new one comes. The refused one is another
 * session's (`session_mismatch`: useless from now on), or it expired: its renewal failed, or never ran because the
 * computer slept through it. That one stays held when no new one comes, so what is already shown stays too, and the
 * next fetch asks again.
 */
export async function tokenAfterRefusal(
	response: Response,
	{ reissueToken, retryToken }: Pick<MediaSession, "reissueToken" | "retryToken">,
): Promise<string | null> {
	return (await isSessionMismatch(response)) ? reissueToken() : retryToken();
}
