// Playback quality metrics for one view of a source: startup time, rebuffering, errors, bitrate and watch time, read
// from the <video> and its hls.js, batched into beacons to the delivery host. Off for sources that aren't Devultur
// delivery URLs, or with `metrics: false`. No cookies and no personal data: a random id per view.
import type Hls from "hls.js";
import { PlaybackEngine } from "../playback-metrics/collector";
import {
	createMetricsSession,
	FLUSH_INTERVAL_MS,
	type MetricsSession,
	metricsTargetFor,
} from "../playback-metrics/session";
import { isHlsUrl } from "./media-source";
import type { VideoPlayerOptions } from "./state";

export interface PlaybackMetricsOptions {
	src: string;
	isEnabled?: boolean;
	/** The viewer token now: it can be refreshed mid-view, which doesn't start a new one. */
	token: () => string | undefined;
}

export interface AttachedMetrics {
	/** The hls.js playing the source, or null when the element plays it. */
	setHls: (hls: Hls | null) => void;
	/** Sends what's pending and stops. */
	detach: () => void;
}

const nativeErrorCode = (video: HTMLVideoElement) => `MEDIA_ERR_${video.error?.code ?? 0}`;

function followHls(hls: Hls, session: MetricsSession): () => void {
	const { Events } = hls.constructor as typeof Hls;
	const { collector, now } = session;
	collector.setEngine(PlaybackEngine.HLS_JS);
	const handleLevelSwitched = (_event: unknown, data: { level: number }) =>
		collector.handleRenditionSwitch(hls.levels[data.level]?.bitrate ?? 0, now());
	const handleError = (_event: unknown, data: { type: string; details: string; fatal: boolean }) =>
		collector.handleError({ code: `${data.type}:${data.details}`, isFatal: data.fatal }, now());
	hls.on(Events.LEVEL_SWITCHED, handleLevelSwitched);
	hls.on(Events.ERROR, handleError);
	return () => {
		hls.off(Events.LEVEL_SWITCHED, handleLevelSwitched);
		hls.off(Events.ERROR, handleError);
	};
}

/** Starts a view's metrics on `video`. Returns null when they're off for this source. */
export function attachPlaybackMetrics(
	video: HTMLVideoElement,
	options: PlaybackMetricsOptions,
): AttachedMetrics | null {
	const target = metricsTargetFor(options.src, options.isEnabled);
	if (!target) return null;
	const engine = isHlsUrl(options.src) ? PlaybackEngine.NATIVE : PlaybackEngine.PROGRESSIVE;
	// Freeze the whole view's clock in the back-forward cache. Startup, stalls and bitrate samples all use it.
	let cachedAt: number | undefined;
	let cachedMs = 0;
	const session = createMetricsSession({
		target,
		engine,
		viewerToken: options.token,
		now: () => (cachedAt ?? Date.now()) - cachedMs,
	});
	const { collector, now } = session;
	let unfollowHls: (() => void) | null = null;
	let isDetached = false;

	const videoListeners: Record<string, () => void> = {
		play: () => collector.handlePlayIntent(now()),
		playing: () => collector.handlePlaying(now()),
		waiting: () => collector.handleWaiting(now()),
		pause: () => collector.handlePause(now()),
		// Another file in the same view (its URL's token changed): loading it stops playback without a pause, and a seek
		// in flight without its `seeked`.
		emptied: () => {
			collector.handlePause(now());
			collector.handleSeeked();
		},
		seeking: () => collector.handleSeeking(now()),
		seeked: () => collector.handleSeeked(),
		timeupdate: () => collector.handleTimeUpdate(video.currentTime, video.duration),
		ended: () => {
			collector.handleEnded(now());
			session.flush();
		},
		// With hls.js attached, its errors count instead (codes and the fatal flag), so nothing counts twice.
		error: () => {
			if (!unfollowHls) collector.handleError({ code: nativeErrorCode(video), isFatal: true }, now());
		},
	};
	// The video's own document and window: a frame going away fires them there, not in the page around it.
	const { ownerDocument } = video;
	const view = ownerDocument.defaultView;
	const handleVisibilityChange = () => {
		if (ownerDocument.visibilityState === "hidden") session.flush();
	};
	const handlePageHide = (event: PageTransitionEvent) => {
		if (!event.persisted) return detach();
		cachedAt ??= Date.now();
		session.flush();
	};
	const handlePageShow = (event: PageTransitionEvent) => {
		if (!event.persisted || cachedAt === undefined) return;
		cachedMs += Math.max(0, Date.now() - cachedAt);
		cachedAt = undefined;
		if (video.paused || video.ended) collector.handlePause(now());
	};

	for (const [type, listener] of Object.entries(videoListeners)) video.addEventListener(type, listener);
	ownerDocument.addEventListener("visibilitychange", handleVisibilityChange);
	view?.addEventListener("pagehide", handlePageHide);
	view?.addEventListener("pageshow", handlePageShow);
	const flushTimer = setInterval(() => {
		if (!ownerDocument.defaultView) return detach();
		session.flush();
	}, FLUSH_INTERVAL_MS);

	function detach() {
		if (isDetached) return;
		isDetached = true;
		clearInterval(flushTimer);
		unfollowHls?.();
		unfollowHls = null;
		for (const [type, listener] of Object.entries(videoListeners)) video.removeEventListener(type, listener);
		ownerDocument.removeEventListener("visibilitychange", handleVisibilityChange);
		view?.removeEventListener("pagehide", handlePageHide);
		view?.removeEventListener("pageshow", handlePageShow);
		// If pagehide was missed, the removal time is unknown. A late flush would count time after removal.
		if (ownerDocument.defaultView) session.flush();
	}

	return {
		setHls: (hls) => {
			if (isDetached) return;
			unfollowHls?.();
			unfollowHls = hls ? followHls(hls, session) : null;
			// Back to what the element plays itself, as when hls.js gives way to a file or native HLS.
			if (!hls) collector.setEngine(engine);
		},
		detach,
	};
}

/** What makes a view: the media it plays, wherever its URL's query (a token) changes. Null when metrics are off. */
function viewOf(options: VideoPlayerOptions): string | null {
	if (!options.src) return null;
	const target = metricsTargetFor(options.src, options.metrics);
	return target && `${target.endpoint} ${target.key}`;
}

/**
 * A player's metrics over time: a view per media, started when the video is in the page, following hls.js while it
 * plays the source. Call `update` before loading a new source, so the view that ends flushes with its own engine.
 */
export function createMetricsControl(options: () => VideoPlayerOptions) {
	let video: HTMLVideoElement | null = null;
	let hls: Hls | null = null;
	let metrics: AttachedMetrics | null = null;
	let view: string | null = null;
	// The view's own token: a view that ends because the source changed sends its last beacon with it, not the next
	// media's.
	let viewToken: string | undefined;

	const stop = () => {
		metrics?.detach();
		metrics = null;
		view = null;
	};
	const update = () => {
		const next = viewOf(options());
		if (metrics && next === view) {
			// The same view with a refreshed token.
			viewToken = options().token;
			return;
		}
		stop();
		const { src, metrics: isEnabled, token } = options();
		if (!video || !src || !next) return;
		view = next;
		viewToken = token;
		metrics = attachPlaybackMetrics(video, { src, isEnabled, token: () => viewToken });
		metrics?.setHls(hls);
	};

	return {
		/** Starts measuring on `element`; the returned function stops. */
		attach: (element: HTMLVideoElement) => {
			// A new element is a new view, even of the same media.
			stop();
			video = element;
			update();
			return () => {
				// Another element may have taken its place already: its view goes on.
				if (video !== element) return;
				stop();
				video = null;
			};
		},
		/** The options changed: a new view only when the media or the opt-out did. */
		update,
		setHls: (engine: Hls | null) => {
			hls = engine;
			metrics?.setHls(engine);
		},
		stop,
	};
}
