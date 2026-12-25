"use client";

import React from "react";
import { type DevulturMedia, mediaUrl } from "@devultur/core";
import { fetchMedia, MediaFetchError, tokenUnavailableError } from "./media-fetch";
import { useDevultur } from "./provider-hooks";
import { useRequestTokenWhen } from "./request-token";

export interface DownloadLinkProps
	extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "download" | "media"> {
	media: DevulturMedia | null | undefined;
	/** Name it downloads as. Without this it uses the upload's original name. */
	filename?: string;
	/**
	 * A private download that failed: `token_unavailable` when the viewer token couldn't be issued, right away or after
	 * the press waited for it (`useDevultur().retryToken()` tries again), `http_error` when the delivery refused it.
	 */
	onDownloadError?: (error: MediaFetchError) => void;
	children: React.ReactNode;
}

/** A press waiting for the viewer token: of which file, and from which issuance. */
interface WaitingPress {
	file: string;
	retryToken: () => Promise<string | null>;
}

/**
 * `<a>` that downloads a media with its original name (token-transparent). The worker serves it with
 * `Content-Disposition: attachment`, so a click downloads the file instead of opening it in a tab.
 *
 * Private: an `<a download>` NAVIGATES, and a navigation can't send `${SESSION_HEADER}` → with session
 * binding the gate gives a 401. So, for private media, we intercept the click, blob-fetch with the header
 * (like private `<Image>`) and trigger the download from the object URL. Public keeps native navigation. A press before
 * the viewer token is there waits for it, and pressing again meanwhile does nothing more.
 */
export function DownloadLink({ media, filename, onDownloadError, children, ...anchorProps }: DownloadLinkProps) {
	const devultur = useDevultur();
	const { url, token, tokenStatus, tokenError, baseUrl, sessionSecret, reissueToken, retryToken } = devultur;
	useRequestTokenWhen(devultur, media?.visibility === "private");
	const waitingPressRef = React.useRef<WaitingPress | null>(null);

	const handleClick = React.useCallback(
		async (event: React.MouseEvent<HTMLAnchorElement>) => {
			// Public (or no media/baseUrl) → let the `<a>` navigate (tokenless, cacheable, no header).
			if (media?.visibility !== "private" || !baseUrl) return;
			event.preventDefault();
			if (tokenStatus === "error") {
				onDownloadError?.(tokenUnavailableError(tokenError));
				return;
			}
			let viewerToken = token;
			if (!viewerToken) {
				const press = { file: mediaUrl(baseUrl, media, { download: filename ?? true }), retryToken };
				const waiting = waitingPressRef.current;
				if (waiting?.file === press.file && waiting.retryToken === retryToken) return;
				waitingPressRef.current = press;
				// Shares the issuance in flight, or starts the first one. `null`: it failed, or it's no longer the one asked for.
				viewerToken = await retryToken();
				if (waitingPressRef.current === press) waitingPressRef.current = null;
			}
			if (!viewerToken) {
				onDownloadError?.(tokenUnavailableError());
				return;
			}
			// URL with an explicit token → on retry we use the fresh token (the context's `url()` would stay
			// stale inside the handler until the next render).
			const response = await fetchMedia({
				buildUrl: (freshToken) => mediaUrl(baseUrl, media, { download: filename ?? true, token: freshToken }),
				token: viewerToken,
				sessionSecret,
				reissueToken,
			});
			if (!response.ok) {
				const status = response.status;
				onDownloadError?.(new MediaFetchError("http_error", `Media fetch failed: ${status}`, status));
				return;
			}
			const objectUrl = URL.createObjectURL(await response.blob());
			const anchor = document.createElement("a");
			anchor.href = objectUrl;
			anchor.download = filename ?? media.filename ?? "download";
			anchor.click();
			URL.revokeObjectURL(objectUrl);
		},
		[
			media,
			baseUrl,
			token,
			tokenStatus,
			tokenError,
			filename,
			sessionSecret,
			reissueToken,
			retryToken,
			onDownloadError,
		],
	);

	if (!media) return null;
	return (
		<a href={url(media, { download: filename ?? true })} download {...anchorProps} onClick={handleClick}>
			{children}
		</a>
	);
}
