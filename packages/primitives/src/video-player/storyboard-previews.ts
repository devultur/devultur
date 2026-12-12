// The seek bar's storyboard previews for a player: the storyboard, loaded while the video is in the page and again
// when its URL or the credentials change, and the time under the pointer.
import type { PrimitiveContext } from "@ui-sdk/core";
import { isSameOrigin } from "./origin";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";
import { type LoadedStoryboard, loadStoryboard } from "./storyboard-loader";

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;

// Like the captions: only a storyboard on the video's own origin gets the credentials.
const isTrusted = ({ storyboard, src }: VideoPlayerOptions) =>
	Boolean(storyboard && src && isSameOrigin(storyboard, src));

export function createStoryboardPreviews(context: Context) {
	const { store } = context;
	let loaded: LoadedStoryboard | null = null;
	let request: AbortController | null = null;
	let isAttached = false;

	const stopLoading = () => {
		request?.abort();
		request = null;
	};
	// Drops the storyboard showing and stops any load in flight; a sheet that still arrives is freed at once.
	const release = () => {
		stopLoading();
		loaded?.release();
		loaded = null;
	};
	const clear = () => {
		release();
		store.set({ storyboard: [], preview: null });
	};

	// New credentials load it again behind the frames showing, which stay until the new ones are in.
	const load = ({ isRefresh = false } = {}) => {
		if (isRefresh) stopLoading();
		else clear();
		const options = context.options();
		const { storyboard, token, sessionSecret } = options;
		// Without the video's URL there's no telling whether the storyboard may have the credentials: it waits for it.
		if (!isAttached || !storyboard || !options.src) return;
		const access = isTrusted(options) ? { token, sessionSecret } : {};
		const current = new AbortController();
		request = current;
		loadStoryboard(storyboard, { ...access, signal: current.signal })
			.then((result) => {
				if (current.signal.aborted) return result.release();
				request = null;
				loaded?.release();
				loaded = result;
				store.set({ storyboard: result.cues });
			})
			.catch((error: unknown) => {
				// Stopped on purpose: another storyboard, new credentials or the player going away.
				if (!current.signal.aborted) console.warn("[devultur] storyboard:", error);
			});
	};

	return {
		/** The video is in the page: the storyboard can load from now on. */
		attach: () => {
			isAttached = true;
			load();
		},
		/** The video left the page: nothing loads for it until another comes. */
		detach: () => {
			isAttached = false;
			clear();
		},
		handleOptions: (options: VideoPlayerOptions, previous: VideoPlayerOptions) => {
			// A new video's URL (or its token in the query) changes nothing unless it moves the storyboard onto or off its
			// origin, and so what the storyboard is sent.
			const isNewTrust = isTrusted(options) !== isTrusted(previous);
			const isNewAccess = options.token !== previous.token || options.sessionSecret !== previous.sessionSecret;
			const isFirstSource = !previous.src && Boolean(options.src);
			if (options.storyboard !== previous.storyboard || isFirstSource) load();
			else if (isNewAccess || isNewTrust) load({ isRefresh: true });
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
