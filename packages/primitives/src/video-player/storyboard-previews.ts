// The seek bar's storyboard previews for a player: the storyboard, loaded once the video is in the page and again when
// its URL or the credentials change, and the time under the pointer.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";
import { type LoadedStoryboard, loadStoryboard } from "./storyboard-loader";

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;

export function createStoryboardPreviews(context: Context) {
	const { store } = context;
	let loaded: LoadedStoryboard | null = null;
	let request = 0;
	let isAttached = false;

	// Drops the storyboard showing and any load in flight; a load that finishes later frees what it made.
	const release = () => {
		request++;
		loaded?.release();
		loaded = null;
	};

	const load = () => {
		release();
		store.set({ storyboard: [], preview: null });
		const { storyboard: src, token, sessionSecret } = context.options();
		if (!isAttached || !src) return;
		const current = request;
		loadStoryboard(src, { token, sessionSecret })
			.then((result) => {
				if (current !== request) return result.release();
				loaded = result;
				store.set({ storyboard: result.cues });
			})
			.catch((error: unknown) => console.warn("[devultur] storyboard:", error));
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
