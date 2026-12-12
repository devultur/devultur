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
	const session = createMetricsSession({ target, engine, viewerToken: options.token });
	const { collector, now } = session;
	let unfollowHls: (() => void) | null = null;

	const videoListeners: Record<string, () => void> = {
		play: () => collector.handlePlayIntent(now()),
		playing: () => collector.handlePlaying(now()),
		waiting: () => collector.handleWaiting(now()),
		pause: () => collector.handlePause(now()),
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
	const handleVisibilityChange = () => {
		if (document.visibilityState === "hidden") session.flush();
	};
	const handlePageHide = () => session.flush();

	for (const [type, listener] of Object.entries(videoListeners)) video.addEventListener(type, listener);
	document.addEventListener("visibilitychange", handleVisibilityChange);
	window.addEventListener("pagehide", handlePageHide);
	const flushTimer = setInterval(() => session.flush(), FLUSH_INTERVAL_MS);

	return {
		setHls: (hls) => {
			unfollowHls?.();
			unfollowHls = hls ? followHls(hls, session) : null;
		},
		detach: () => {
			clearInterval(flushTimer);
			unfollowHls?.();
			unfollowHls = null;
			for (const [type, listener] of Object.entries(videoListeners)) video.removeEventListener(type, listener);
			document.removeEventListener("visibilitychange", handleVisibilityChange);
			window.removeEventListener("pagehide", handlePageHide);
			session.flush();
		},
	};
}
