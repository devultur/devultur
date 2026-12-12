// The seek bar's storyboard previews for a player: the storyboard, loaded once the video is in the page and again when
// its URL or the credentials change, and the time under the pointer.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";
import { type LoadedStoryboard, loadStoryboard } from "./storyboard-loader";

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;

export function createStoryboardPreviews(context: Context) {
	const { store } = context;
	let loaded: LoadedStoryboard | null = null;
	let request: AbortController | null = null;
	let isAttached = false;

	// Drops the storyboard showing and stops any load in flight; a sheet that still arrives is freed at once.
	const release = () => {
		request?.abort();
		request = null;
		loaded?.release();
		loaded = null;
	};

	const load = () => {
		release();
		store.set({ storyboard: [], preview: null });
		const { storyboard: src, token, sessionSecret } = context.options();
		if (!isAttached || !src) return;
		request = new AbortController();
		const { signal } = request;
		loadStoryboard(src, { token, sessionSecret, signal })
			.then((result) => {
				if (signal.aborted) return result.release();
				loaded = result;
				store.set({ storyboard: result.cues });
			})
			.catch((error: unknown) => {
				// Stopped on purpose: another storyboard, new credentials or the player going away.
				if (!signal.aborted) console.warn("[devultur] storyboard:", error);
			});
	};

	return {
		/** The video is in the page: the storyboard can load from now on. */
		attach: () => {
			isAttached = true;
			load();
		},
		handleOptions: (options: VideoPlayerOptions, previous: VideoPlayerOptions) => {
			const isNewAccess = options.token !== previous.token || options.sessionSecret !== previous.sessionSecret;
			if (options.storyboard !== previous.storyboard || isNewAccess) load();
		},
		/** Where the pointer is on the seek bar, 0–1, or null once it leaves. */
		preview: (fraction: number | null) => {
			const { duration, storyboard, preview } = store.get();
			// A live stream (an endless duration) has no time under the pointer.
			const hasTimeline = Number.isFinite(duration) && duration > 0 && storyboard.length > 0;
			const time = fraction === null || !hasTimeline ? null : fraction * duration;
			if (time !== preview) store.set({ preview: time });
		},
		release,
	};
}
