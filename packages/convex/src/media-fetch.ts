// Delivery fetch shared by `<Image>`, `<DownloadLink>`, `useMediaObjectUrl` and `<Preview>`. A native `<img src>`, a
// navigation or an `<iframe src>` can't send `${SESSION_HEADER}`, so private media is fetched here with the header and
// handed to the element as an object URL. A 401 asks for a new viewer token once and retries.
import { SESSION_HEADER } from "@devultur/core";
import { tokenAfterRefusal } from "./image-recovery";
import { trustedContentType } from "./preview-type";

/** Why a media couldn't be fetched or shown. Stable: match on it, not on `message`. */
export type MediaFetchErrorCode =
	/** The delivery answered with a non-2xx status (`status` has it), or never answered (a network failure: no `status`). */
	| "http_error"
	/** `Content-Length`, or the streamed body, exceeds `maxBytes`. */
	| "too_large"
	/** The expected content type isn't one that can be previewed inline. */
	| "unsupported_type"
	/** The response's `Content-Type` doesn't agree with the expected one. */
	| "type_mismatch"
	/** No viewer token for private media: its issuance failed (`useDevultur().tokenError` has why) or was refused. */
	| "token_unavailable"
	/** The delivery refused the token for this browser session, also after a re-issue (video playback). */
	| "session_mismatch"
	/** A PDF has more pages than `maxPages`: only the first ones are shown (`details: { shown, total }`). */
	| "page_cap"
	/** The bytes arrived but couldn't be shown: pdf.js can't open the PDF, or the video can't be played. */
	| "render_failed";

/** `ErrorOptions` plus the code's `details`. */
export interface MediaFetchErrorOptions extends ErrorOptions {
	details?: Readonly<Record<string, unknown>>;
}

export class MediaFetchError extends Error {
	readonly code: MediaFetchErrorCode;
	/** HTTP status, for `http_error` when the delivery answered. */
	readonly status?: number;
	/** The code's extra fields, e.g. `page_cap`'s `{ shown, total }`. */
	readonly details?: Readonly<Record<string, unknown>>;

	constructor(code: MediaFetchErrorCode, message: string, status?: number, options?: MediaFetchErrorOptions) {
		super(message, options);
		this.name = "MediaFetchError";
		this.code = code;
		this.status = status;
		this.details = options?.details;
	}
}

/** The fetch never got an answer (offline, DNS, a reset connection): `http_error` without `status`. */
export function networkError(cause: unknown): MediaFetchError {
	return new MediaFetchError("http_error", "Media fetch failed: no response", undefined, { cause });
}

/** A PDF past `maxPages`: the first `shown` of its `total` pages are shown. */
export function pageCapError(shown: number, total: number): MediaFetchError {
	const message = `Showing the first ${shown} of ${total} pages`;
	return new MediaFetchError("page_cap", message, undefined, { details: { shown, total } });
}

/** The bytes arrived but couldn't be shown (`cause`: pdf.js's or the player's error). */
export function renderFailedError(cause: unknown): MediaFetchError {
	return new MediaFetchError("render_failed", "The media couldn't be rendered", undefined, { cause });
}

/** Private media can't be fetched: the viewer token couldn't be issued (`cause`: the issuance's error). */
export function tokenUnavailableError(cause?: Error | null): MediaFetchError {
	return new MediaFetchError("token_unavailable", "No viewer token: its issuance failed", undefined, { cause });
}

export interface MediaFetchRequest {
	/** Delivery URL for a viewer token (`undefined` → no token). */
	buildUrl: (viewerToken: string | undefined) => string;
	token: string | null;
	sessionSecret: string;
	/** For a token of another session. */
	reissueToken: () => Promise<string | null>;
	/** For a token that expired. */
	retryToken: () => Promise<string | null>;
	/** Public delivery sends no token and no header, and never re-issues. Default `true`. */
	isPrivate?: boolean;
	/** `false` → a 401 is returned as is (the caller already re-issued for this media). Default `true`. */
	canReissue?: boolean;
	/** Called right before the re-issue. */
	onReissue?: () => void;
	signal?: AbortSignal;
}

/** Fetches a delivery URL; a private 401 (another session's token, or an expired one) gets a new token once and retries. */
export async function fetchMedia(request: MediaFetchRequest): Promise<Response> {
	const { buildUrl, token, sessionSecret, signal, isPrivate = true, canReissue = true } = request;
	const headers = isPrivate && sessionSecret ? { [SESSION_HEADER]: sessionSecret } : undefined;
	const response = await fetch(buildUrl(isPrivate ? (token ?? undefined) : undefined), { headers, signal });
	if (!isPrivate || !canReissue || response.status !== 401) return response;

	request.onReissue?.();
	const freshToken = await tokenAfterRefusal(response, token, request);
	if (!freshToken) return response;
	return fetch(buildUrl(freshToken), { headers, signal });
}

export interface LoadedMedia {
	bytes: Uint8Array<ArrayBuffer>;
	/** The type the bytes may be trusted with (see `trustedContentType`), never the response's verbatim. */
	contentType: string;
}

/**
 * Fetches a media body, checking its type before reading it and its size while reading it.
 * `contentType` is the type the caller expects; without it, the response's type is kept only if allowlisted.
 */
export async function loadMedia(
	request: MediaFetchRequest & { maxBytes?: number; contentType?: string },
): Promise<LoadedMedia> {
	const response = await fetchMedia(request);
	if (!response.ok) {
		throw new MediaFetchError("http_error", `Media fetch failed: ${response.status}`, response.status);
	}
	const trusted = trustedContentType(request.contentType, response.headers.get("content-type"));
	if (!trusted.ok) {
		await response.body?.cancel();
		throw new MediaFetchError(trusted.reason, `Refusing to preview: ${trusted.reason}`);
	}
	const bytes = await readMediaBody(response, request.maxBytes);
	return { bytes, contentType: trusted.contentType };
}

function tooLarge(maxBytes: number): MediaFetchError {
	return new MediaFetchError("too_large", `Media is larger than ${maxBytes} bytes`);
}

/** Reads the body, refusing it up front when `Content-Length` exceeds `maxBytes` and mid-stream when the bytes do. */
export async function readMediaBody(response: Response, maxBytes?: number): Promise<Uint8Array<ArrayBuffer>> {
	if (maxBytes === undefined) return new Uint8Array(await response.arrayBuffer());
	const declaredBytes = Number(response.headers.get("content-length") ?? Number.NaN);
	if (declaredBytes > maxBytes) {
		await response.body?.cancel();
		throw tooLarge(maxBytes);
	}
	if (!response.body) return new Uint8Array(0);
	return readCapped(response.body, maxBytes);
}

// `Content-Length` can be missing or wrong (compressed or chunked responses), so the cap also holds while streaming.
async function readCapped(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let byteCount = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		byteCount += value.byteLength;
		if (byteCount > maxBytes) {
			await reader.cancel();
			throw tooLarge(maxBytes);
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(byteCount);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}
