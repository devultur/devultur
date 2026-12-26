"use client";

import React from "react";
import { type DevulturMedia, mediaUrl } from "@devultur/core";
import {
	fetchMedia,
	MediaFetchError,
	type MediaFetchRequest,
	networkError,
	tokenUnavailableError,
} from "./media-fetch";
import { useDevultur } from "./provider-hooks";
import { useRequestTokenWhen } from "./request-token";

export interface DownloadLinkProps
	extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "download" | "media"> {
	media: DevulturMedia | null | undefined;
	/** Name it downloads as. Without this it uses the upload's original name. */
	filename?: string;
	/**
	 * A private download that failed: `token_unavailable` when the viewer token the press waited for couldn't be issued
	 * (`useDevultur().tokenError` has why), `http_error` when the delivery refused it, or never answered (no `status`).
	 * The next press tries again.
	 */
	onDownloadError?: (error: MediaFetchError) => void;
	children: React.ReactNode;
}

/** A press waiting for the viewer token: of which file, and from which issuance. */
interface WaitingPress {
	file: string;
	retryToken: () => Promise<string | null>;
}

/** The file, or why it didn't come. */
async function fetchFile(request: MediaFetchRequest): Promise<Blob | MediaFetchError> {
	try {
		const response = await fetchMedia(request);
		if (response.ok) return await response.blob();
		return new MediaFetchError("http_error", `Media fetch failed: ${response.status}`, response.status);
	} catch (error) {
		return networkError(error);
	}
}

/**
 * `<a>` that downloads a media with its original name (token-transparent). The worker serves it with
 * `Content-Disposition: attachment`, so a click downloads the file instead of opening it in a tab.
 *
 * Private: an `<a download>` NAVIGATES, and a navigation can't send `${SESSION_HEADER}` → with session
 * binding the gate gives a 401. So, for private media, we intercept the click, blob-fetch with the header
 * (like private `<Image>`) and trigger the download from the object URL. Public keeps native navigation. A press without
 * a viewer token waits for one, and pressing again meanwhile does nothing more. Somebody is asking, so it also asks again
 * where the last issuance failed.
 */
export function DownloadLink({ media, filename, onDownloadError, children, ...anchorProps }: DownloadLinkProps) {
	const devultur = useDevultur();
	const { url, token, baseUrl, sessionSecret, reissueToken, retryToken } = devultur;
	useRequestTokenWhen(devultur, media?.visibility === "private");
	const waitingPressRef = React.useRef<WaitingPress | null>(null);

	const handleClick = React.useCallback(
		async (event: React.MouseEvent<HTMLAnchorElement>) => {
			// Public (or no media/baseUrl) → let the `<a>` navigate (tokenless, cacheable, no header).
			if (media?.visibility !== "private" || !baseUrl) return;
			event.preventDefault();
			let viewerToken = token;
			if (!viewerToken) {
				const press = { file: mediaUrl(baseUrl, media, { download: filename ?? true }), retryToken };
				const waiting = waitingPressRef.current;
				if (waiting?.file === press.file && waiting.retryToken === retryToken) return;
				waitingPressRef.current = press;
				// Shares the issuance in flight, or starts one. `null`: it failed, or it's no longer the one asked for.
				viewerToken = await retryToken();
				if (waitingPressRef.current === press) waitingPressRef.current = null;
			}
			if (!viewerToken) {
				onDownloadError?.(tokenUnavailableError());
				return;
			}
			// URL with an explicit token → on retry we use the fresh token (the context's `url()` would stay
			// stale inside the handler until the next render).
			const file = await fetchFile({
				buildUrl: (freshToken) => mediaUrl(baseUrl, media, { download: filename ?? true, token: freshToken }),
				token: viewerToken,
				sessionSecret,
				reissueToken,
				retryToken,
			});
			if (file instanceof MediaFetchError) {
				onDownloadError?.(file);
				return;
			}
			const objectUrl = URL.createObjectURL(file);
			const anchor = document.createElement("a");
			anchor.href = objectUrl;
			anchor.download = filename ?? media.filename ?? "download";
			anchor.click();
			URL.revokeObjectURL(objectUrl);
		},
		[media, baseUrl, token, filename, sessionSecret, reissueToken, retryToken, onDownloadError],
	);

	if (!media) return null;
	return (
		<a href={url(media, { download: filename ?? true })} download {...anchorProps} onClick={handleClick}>
			{children}
		</a>
	);
}
