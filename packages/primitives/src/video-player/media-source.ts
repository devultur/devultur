// Loads a source into a <video>: hls.js for an HLS playlist where the browser needs Media Source Extensions, the
// element itself otherwise (a file, or HLS on Safari). Framework-free: the player primitive attaches it when its
// video part binds.
import { SESSION_HEADER } from "@devultur/core";
import type Hls from "hls.js";
import { videoPlayerErrorOf } from "../hls-error";
import type { QualityLevel, VideoPlayerError } from "../types";
import { isSameOrigin } from "./origin";

const HLS_EXTENSION = ".m3u8";

export function isHlsUrl(src: string): boolean {
	return src.endsWith(HLS_EXTENSION) || src.includes(`${HLS_EXTENSION}?`);
}

/** What a private source's requests carry, read at each request: a refreshed token applies without a reload. */
export interface MediaAccess {
	/** Viewer token: sent as a bearer on the playlist and segment requests to the playlist's own origin. */
	token?: string;
	/** Session secret: sent in `${SESSION_HEADER}` with the token (session binding). */
	sessionSecret?: string;
}

export interface MediaSourceOptions {
	src: string;
	access: () => MediaAccess;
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

function hlsConfig(src: string, access: () => MediaAccess) {
	return {
		xhrSetup: (xhr: XMLHttpRequest, url: string) => {
			xhr.open("GET", url, true);
			const { token, sessionSecret } = access();
			// Only to the playlist's origin: a segment or key a playlist points at elsewhere never sees the token.
			if (!token || !isSameOrigin(url, src)) return;
			xhr.setRequestHeader("Authorization", `Bearer ${token}`);
			// Session binding: the secret goes in a header (never the URL), so the playlist and segments pass the
			// session gate like the token.
			if (sessionSecret) xhr.setRequestHeader(SESSION_HEADER, sessionSecret);
		},
	};
}

// -1 while hls.js picks the rendition itself: `quality` is what the viewer chose, not what ABR plays now.
const chosenLevel = (engine: Hls, level: number) => (engine.autoLevelEnabled ? -1 : level);

/** Loads `options.src` into `video`. Call `detach` before loading another source or when the player goes away. */
export function attachSource(video: HTMLVideoElement, options: MediaSourceOptions): AttachedSource {
	let hls: Hls | null = null;
	let isDetached = false;
	let isPlayingNatively = false;
	const playNatively = () => {
		isPlayingNatively = true;
		video.src = options.src;
		options.onQualities([], -1);
	};
	const detach = () => {
		isDetached = true;
		// Who follows the engine lets go of it first: destroying it is no playback of theirs.
		options.onEngine?.(null);
		hls?.destroy();
		hls = null;
		if (!isPlayingNatively) return;
		// Lets go of the file, so a player whose source goes away stops showing and buffering it.
		video.removeAttribute("src");
		video.load();
	};
	if (!isHlsUrl(options.src)) {
		playNatively();
		return { setQuality: () => {}, detach };
	}

	import("hls.js")
		.then(({ default: HlsConstructor }) => {
			if (isDetached) return;
			if (!HlsConstructor.isSupported()) {
				playNatively();
				return;
			}
			const engine = new HlsConstructor(hlsConfig(options.src, options.access));
			hls = engine;
			engine.on(HlsConstructor.Events.MANIFEST_PARSED, () => {
				const qualities = engine.levels.map(({ height, width, bitrate }) => ({ height, width, bitrate }));
				options.onQualities(qualities, chosenLevel(engine, engine.currentLevel));
			});
			engine.on(HlsConstructor.Events.LEVEL_SWITCHED, (_event, data) =>
				options.onQuality(chosenLevel(engine, data.level)),
			);
			engine.on(HlsConstructor.Events.ERROR, (_event, data) => {
				const error = videoPlayerErrorOf(data);
				if (error) options.onError(error);
			});
			engine.loadSource(options.src);
			engine.attachMedia(video);
			options.onEngine?.(engine);
		})
		.catch(() => {
			if (isDetached) return;
			// hls.js didn't load, or its engine failed to start: that engine goes, and the browser plays the playlist
			// itself if it can.
			hls?.destroy();
			hls = null;
			playNatively();
		});

	return {
		setQuality: (level) => {
			// Assigning currentLevel flushes the buffer. The playing level can lag behind the viewer's choice.
			if (hls && hls.manualLevel !== level) hls.currentLevel = level;
		},
		detach,
	};
}
