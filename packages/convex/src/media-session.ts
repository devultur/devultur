"use client";

// What both providers share: the browser session secret, the viewer token and the delivery helpers built on them.
import React from "react";
import {
	buildMediaUrl,
	type DevulturMedia,
	type MediaUrlOptions,
	mediaCaptionPath,
	mediaUrl,
	SESSION_HEADER,
} from "@devultur/core";
import type { FunctionReference } from "convex/server";
import { tokenAfterRefusal } from "./image-recovery";
import { tokenUnavailableError } from "./media-fetch";
import { type IssueViewerToken, type TokenStatus, useViewerToken, type ViewerTokenArgs } from "./viewer-token";

/** Transform/delivery options for media URLs (without `token`, which the context injects). */
export type MediaRenderOptions = Omit<MediaUrlOptions, "token">;

/**
 * The viewer token action: the component's `issueViewerToken` (as `defineDevulturFunctions` or `exposeApi` export it,
 * where `sessionSecret` is optional) or an app's own, which may require it. The providers always send it.
 */
export type ViewerTokenAction = FunctionReference<"action", "public", { sessionSecret?: string }>;

export interface MediaSession {
	token: string | null;
	/** Where the viewer token stands; `"error"` makes private previews fail fast with `token_unavailable`. */
	tokenStatus: TokenStatus;
	/** Why the last issuance failed (the action threw or returned no token), while `tokenStatus` is `"error"`. */
	tokenError: Error | null;
	/** Issues the viewer token again (after a failure, for example). Resolves to the new token, or `null`. */
	retryToken: () => Promise<string | null>;
	/**
	 * Asks for the viewer token where it's issued lazily (`<DevulturViewerProvider lazyToken>`): the first private media
	 * shown calls it, and so must code that reads `token` itself. A no-op once asked, and where the token is issued
	 * right away (the default).
	 */
	requestToken: () => void;
	baseUrl: string | null;
	/** Browser session secret → sent in `${SESSION_HEADER}` on every private delivery. */
	sessionSecret: string;
	/** Delivery URL from a reference (non-hook → usable in handlers and `.map`). Token-transparent. */
	url: (media: DevulturMedia, options?: MediaRenderOptions) => string;
	/**
	 * Downloads a video's subtitle text for a locale (auth-transparent). Without a viewer token it rejects with the
	 * `MediaFetchError` code `token_unavailable`, and once an issuance failed it doesn't ask for one: `retryToken()` does.
	 */
	getCaptionsText: (media: DevulturMedia, locale: string) => Promise<string>;
	/**
	 * Re-issues the viewer token (new session fingerprint with the current UA/IP) and updates the context.
	 * Single-flight: concurrent calls share the same issuance. Returns the new token (or null if it
	 * failed). The render uses it to transparently recover from a 401 `session_mismatch`.
	 */
	reissueToken: () => Promise<string | null>;
}

interface MediaSessionOptions {
	issueViewerToken: IssueViewerToken;
	/** The action's name: with another one, the current token is dropped. */
	actionName?: string;
	tokenArgs?: ViewerTokenArgs;
	baseUrl?: string;
	/** Issue the viewer token only once a private media asks for it (`requestToken`). Default `false`. */
	isLazy?: boolean;
}

export function useMediaSession(options: MediaSessionOptions): MediaSession {
	const { issueViewerToken, actionName, tokenArgs, baseUrl, isLazy } = options;
	// Client session secret: generated ONCE (in memory, per app session), bound to the token at
	// issuance, and sent in `${SESSION_HEADER}` on every delivery → real session binding (works even
	// when the token is issued server-side). Empty outside the browser (SSR) → no binding.
	const [sessionSecret] = React.useState(() => (typeof crypto !== "undefined" ? crypto.randomUUID() : ""));
	const { token, tokenStatus, tokenError, reissueToken, retryToken, requestToken } = useViewerToken({
		issueViewerToken,
		actionName,
		sessionSecret,
		tokenArgs,
		isLazy,
	});
	// `url()` runs during a render, where setting the provider's state isn't allowed: it asks once, after the render.
	const hasRequestedRef = React.useRef(!isLazy);
	const requestTokenAfterRender = React.useCallback(() => {
		if (hasRequestedRef.current) return;
		hasRequestedRef.current = true;
		queueMicrotask(requestToken);
	}, [requestToken]);

	const url = React.useCallback(
		(media: DevulturMedia, options?: MediaRenderOptions): string => {
			if (!baseUrl) throw new Error("Devultur `url()` requires `baseUrl` on <DevulturProvider>");
			if (media.visibility === "private" && !token) requestTokenAfterRender();
			return mediaUrl(baseUrl, media, { ...options, token: token ?? undefined });
		},
		[baseUrl, token, requestTokenAfterRender],
	);

	// Read when it runs: a function that changed with each token would make an effect that calls it run for each. An
	// insertion effect, so it's up to date for a child's layout effect too.
	const heldRef = React.useRef({ token, tokenStatus, tokenError });
	React.useInsertionEffect(() => {
		heldRef.current = { token, tokenStatus, tokenError };
	}, [token, tokenStatus, tokenError]);
	const hasToken = token !== null;

	// biome-ignore lint/correctness/useExhaustiveDependencies: a first token changes it, so an effect that failed without one runs again.
	const getCaptionsText = React.useCallback(
		async (media: DevulturMedia, locale: string): Promise<string> => {
			if (!baseUrl) throw new Error("Devultur `getCaptionsText()` requires `baseUrl` on <DevulturProvider>");
			const path = mediaCaptionPath(media, locale);
			if (!path) throw new Error("getCaptionsText: the reference is not a video");
			const isPrivate = media.visibility === "private";

			const fetchWith = (viewerToken: string | undefined) =>
				fetch(buildMediaUrl(baseUrl, path, { token: viewerToken }), {
					headers: sessionSecret ? { [SESSION_HEADER]: sessionSecret } : undefined,
				});

			// Lazy issuance may not have a token yet: this asks for one and waits for it. After a failure it doesn't. The
			// fallback of a preview may be what calls it, and asking takes that fallback down and brings it back.
			const held = heldRef.current;
			if (isPrivate && held.tokenStatus === "error") throw tokenUnavailableError(held.tokenError);
			const viewerToken = isPrivate ? (held.token ?? (await retryToken())) : null;
			if (isPrivate && !viewerToken) throw tokenUnavailableError();
			let response = await fetchWith(viewerToken ?? undefined);
			// 401 (another session's token, or an expired one) → a new token once, and retry. Transparent.
			if (isPrivate && response.status === 401) {
				const fresh = await tokenAfterRefusal(response, viewerToken, { reissueToken, retryToken });
				if (fresh) response = await fetchWith(fresh);
			}
			if (!response.ok) throw new Error(`Captions fetch failed: ${response.status}`);
			return response.text();
		},
		[baseUrl, hasToken, reissueToken, retryToken, sessionSecret],
	);

	return React.useMemo(
		() => ({
			token,
			tokenStatus,
			tokenError,
			retryToken,
			requestToken,
			baseUrl: baseUrl ?? null,
			sessionSecret,
			url,
			getCaptionsText,
			reissueToken,
		}),
		[
			token,
			tokenStatus,
			tokenError,
			retryToken,
			requestToken,
			baseUrl,
			sessionSecret,
			url,
			getCaptionsText,
			reissueToken,
		],
	);
}
