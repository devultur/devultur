// Loads a source into a <video>: hls.js for an HLS playlist where the browser needs Media Source Extensions, the
// element itself otherwise (a file, or HLS on Safari). Framework-free: the player primitive attaches it when its
// video part binds.
import { SESSION_HEADER } from "@devultur/core";
import type Hls from "hls.js";
import { videoPlayerErrorOf } from "../hls-error";
import type { QualityLevel, VideoPlayerError } from "../types";

const HLS_EXTENSION = ".m3u8";

export function isHlsUrl(src: string): boolean {
	return src.endsWith(HLS_EXTENSION) || src.includes(`${HLS_EXTENSION}?`);
}

export interface MediaSourceOptions {
	src: string;
	/** Viewer token: sent as a bearer on every playlist and segment request. */
	token?: string;
	/** Session secret: sent in `${SESSION_HEADER}` with the token (session binding). */
	sessionSecret?: string;
	/** The renditions once the playlist is parsed, and the one playing (-1: automatic). */
	onQualities: (qualities: QualityLevel[], current: number) => void;
	/** The rendition hls.js switched to. */
	onQuality: (level: number) => void;
	/** A playlist or segment that couldn't load: a 401, or an error hls.js can't recover from. */
	onError: (error: VideoPlayerError) => void;
	/** The hls.js instance, once there is one (null when it's destroyed or the element plays the source). */
	onEngine?: (hls: Hls | null) => void;
}

export interface AttachedSource {
	/** Picks a rendition by index, or -1 for automatic. No-op without hls.js. */
	setQuality: (level: number) => void;
	detach: () => void;
}

function hlsConfig(token: string | undefined, sessionSecret: string | undefined) {
	if (!token) return {};
	return {
		xhrSetup: (xhr: XMLHttpRequest, url: string) => {
			xhr.open("GET", url, true);
			xhr.setRequestHeader("Authorization", `Bearer ${token}`);
			// Session binding: the secret goes in a header (never the URL), so the playlist and segments pass the
			// session gate like the token.
			if (sessionSecret) xhr.setRequestHeader(SESSION_HEADER, sessionSecret);
		},
	};
}

/** Loads `options.src` into `video`. Call `detach` before loading another source or when the player goes away. */
export function attachSource(video: HTMLVideoElement, options: MediaSourceOptions): AttachedSource {
	let hls: Hls | null = null;
	let isDetached = false;
	const playNatively = () => {
		video.src = options.src;
		options.onQualities([], -1);
	};
	if (!isHlsUrl(options.src)) {
		playNatively();
		return { setQuality: () => {}, detach: () => {} };
	}

	import("hls.js")
		.then(({ default: HlsConstructor }) => {
			if (isDetached) return;
			if (!HlsConstructor.isSupported()) {
				playNatively();
				return;
			}
			const engine = new HlsConstructor(hlsConfig(options.token, options.sessionSecret));
			engine.on(HlsConstructor.Events.MANIFEST_PARSED, () => {
				const qualities = engine.levels.map(({ height, width, bitrate }) => ({ height, width, bitrate }));
				options.onQualities(qualities, engine.currentLevel);
			});
			engine.on(HlsConstructor.Events.LEVEL_SWITCHED, (_event, data) => options.onQuality(data.level));
			engine.on(HlsConstructor.Events.ERROR, (_event, data) => {
				const error = videoPlayerErrorOf(data);
				if (error) options.onError(error);
			});
			engine.loadSource(options.src);
			engine.attachMedia(video);
			hls = engine;
			options.onEngine?.(engine);
		})
		.catch(() => {
			if (!isDetached) playNatively();
		});

	return {
		setQuality: (level) => {
			if (hls) hls.currentLevel = level;
		},
		detach: () => {
			isDetached = true;
			hls?.destroy();
			hls = null;
			options.onEngine?.(null);
		},
	};
}
