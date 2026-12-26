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

type TokenSource = Pick<MediaSession, "reissueToken" | "retryToken">;

/** A token the delivery answered 401 to, and whether it was another session's. */
interface RefusedToken {
	token: string | null | undefined;
	isMismatch: boolean;
}

/**
 * The last token refused and the one that replaced it, by the `retryToken` it was asked with, which is a different one
 * for other `tokenArgs`. The files of a page are refused one after another: the first asks for a token, and the rest
 * share it.
 */
const replacements = new WeakMap<TokenSource["retryToken"], { refused: string; fresh: string; issuedAt: number }>();

/** A replacement refused sooner than this didn't expire. The delivery refuses them all, and asking again never ends. */
const MIN_TOKEN_LIFE_MS = 10_000;

/**
 * The token to try again with, or `null` when no new one comes. A token of another session (`session_mismatch`) is
 * useless from now on, so it's dropped when asking for another fails. Any other one expired: its renewal failed, or never
 * ran because the computer slept through it. That one stays held when asking fails, so what is already shown stays too,
 * and the next fetch asks again.
 */
export async function replaceToken(
	{ token: refused, isMismatch }: RefusedToken,
	{ reissueToken, retryToken }: TokenSource,
): Promise<string | null> {
	const last = replacements.get(retryToken);
	if (refused && last?.refused === refused) return last.fresh;
	// `abs`: a clock set back since then must not keep a token from being replaced.
	if (refused && last?.fresh === refused && Math.abs(Date.now() - last.issuedAt) < MIN_TOKEN_LIFE_MS) return null;
	const fresh = await (isMismatch ? reissueToken() : retryToken());
	// An action that hands back the same token may have another one next time, so that isn't kept.
	if (refused && fresh && fresh !== refused) replacements.set(retryToken, { refused, fresh, issuedAt: Date.now() });
	return fresh;
}

/** `replaceToken` for a fetch that was answered 401. */
export async function tokenAfterRefusal(
	response: Response,
	token: string | null | undefined,
	source: TokenSource,
): Promise<string | null> {
	return replaceToken({ token, isMismatch: await isSessionMismatch(response) }, source);
}
