// Types shared by the primitives and every framework adapter.

/** A playlist or segment request the player couldn't complete. */
export interface VideoPlayerError {
	/** HTTP status of the failed request, when the server answered. */
	status?: number;
	/** The `code` in the error response's JSON body (e.g. `session_mismatch`), when it had one. */
	code?: string;
	/** True when hls.js stopped playback; a 401 is reported even when hls.js would keep trying. */
	fatal: boolean;
	/** hls.js's error detail, e.g. `manifestLoadError` or `fragLoadError`. */
	details: string;
}

/**
 * Describes a single HLS quality rendition available for selection.
 */
export interface QualityLevel {
	height: number;
	width: number;
	bitrate: number;
}

/**
 * A caption track exposed by the player, identified by locale.
 */
export interface CaptionTrack {
	locale: string;
	label: string;
	src: string;
}
