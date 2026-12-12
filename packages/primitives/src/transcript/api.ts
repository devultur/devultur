// The transcript's api: it follows a player (or the time and lines it's given), keeps the line playing in view, and
// seeks to a line when one is chosen.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerController, VideoPlayerState } from "../video-player/video-player";
import type { VttCue } from "../vtt-parser";
import { lineAt, resolveTranscriptLabels, type TranscriptOptions, type TranscriptState } from "./state";

export interface TranscriptApi {
	/** Seeks to the start of line `index` (0 is the first). */
	seekToCue: (index: number) => void;
	/** For the parts: connects the element and the viewer's scrolling. Not for apps or agents. */
	internal: {
		attachRoot: (root: HTMLElement) => () => void;
		/** The viewer scrolled or moved through the lines: the playing line stops pulling the view for a while. */
		hold: () => void;
	};
}

/** After the viewer scrolls the transcript, how long it waits before following the playing line again. */
export const FOLLOW_PAUSE_MS = 3000;

type Context = PrimitiveContext<TranscriptOptions, TranscriptState, string>;

const isSameCues = (next: readonly VttCue[], previous: readonly VttCue[]) =>
	next.length === previous.length &&
	next.every((cue, index) => {
		const other = previous[index];
		return cue.start === other?.start && cue.end === other.end && cue.text === other.text;
	});

// Brings the line playing into view inside the transcript, never scrolling the page.
function reveal(root: HTMLElement) {
	const line = root.querySelector<HTMLElement>('[data-slot="transcript-cue"][data-active]');
	if (!line) return;
	const box = root.getBoundingClientRect();
	const item = line.getBoundingClientRect();
	if (item.top >= box.top && item.bottom <= box.bottom) return;
	const top = root.scrollTop + (item.top - box.top) - (box.height - item.height) / 2;
	// A DOM without smooth scrolling, like jsdom's, jumps there.
	if (typeof root.scrollTo !== "function") {
		root.scrollTop = top;
		return;
	}
	const isReduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
	root.scrollTo({ top, behavior: isReduced ? "auto" : "smooth" });
}

export function createTranscriptApi(context: Context): TranscriptApi {
	const { store } = context;
	let time = context.options().currentTime ?? 0;
	let isAttached = false;
	let heldUntil = 0;
	let unfollow = () => {};
	// The track whose lines show (or load), and the load that's current.
	let shownTrack: string | null = null;
	let request = 0;

	const pickActive = () => {
		const active = lineAt(store.get().cues, time);
		if (active !== store.get().active) store.set({ active });
	};
	const show = (cues: VttCue[], locale: string | null) => {
		store.set({ cues, locale, isLoading: false });
		pickActive();
	};

	// The player's captions for the locale asked for: the ones it shows come from its state, others from their file,
	// which the player loads once for both.
	const followLines = (state: VideoPlayerState, player: VideoPlayerController) => {
		const locale = context.options().locale ?? state.caption ?? state.captions[0]?.locale;
		const track = state.captions.find((caption) => caption.locale === locale);
		const key = track ? `${track.locale} ${track.src}` : null;
		const isShowing = track && state.caption === track.locale && state.cues.length > 0;
		if (key === shownTrack && !(isShowing && store.get().isLoading)) return;
		shownTrack = key;
		const current = ++request;
		if (!track) return show([], null);
		if (isShowing) return show(state.cues, track.locale);
		store.set({ isLoading: true, locale: track.locale });
		player
			.cuesFor(track.locale)
			.then((cues) => {
				if (current === request) show(cues, track.locale);
			})
			.catch((error: unknown) => {
				if (current !== request) return;
				// Tried once per track: the next one, or a new URL, tries again.
				console.warn("[devultur] transcript:", error);
				show([], track.locale);
			});
	};

	const follow = () => {
		unfollow();
		unfollow = () => {};
		shownTrack = null;
		request++;
		const { player } = context.options();
		if (!player) {
			time = context.options().currentTime ?? 0;
			return show(context.options().cues ?? [], null);
		}
		const sync = () => {
			// Undefined until the player attaches, and once it's gone: the lines stay as they were.
			const state = player.getState() as VideoPlayerState | undefined;
			if (!state) return;
			time = state.currentTime;
			followLines(state, player);
			pickActive();
		};
		unfollow = player.subscribe(sync);
		sync();
	};

	let previous = context.options();
	context.onOptions((options) => {
		const isNewFollow = options.player !== previous.player || options.locale !== previous.locale;
		if (options.labels !== previous.labels) store.set({ labels: resolveTranscriptLabels(options.labels) });
		previous = options;
		if (!isAttached) return;
		if (isNewFollow) return follow();
		if (options.player) return;
		const cues = options.cues ?? [];
		time = options.currentTime ?? 0;
		if (!isSameCues(cues, store.get().cues)) show(cues, null);
		else pickActive();
	});
	context.onDestroy(() => unfollow());

	const api: TranscriptApi = {
		seekToCue: (index) => {
			const { cues } = store.get();
			const cue = Number.isInteger(index) ? cues[index] : undefined;
			if (!cue) {
				const offered = cues.length > 0 ? `0 to ${cues.length - 1}` : "none";
				throw new Error(`No line ${index}. Lines: ${offered}.`);
			}
			const { player, onSeek } = context.options();
			player?.seek(cue.start);
			onSeek?.(cue.start);
			// The line chosen plays now, before the player reports its time.
			time = cue.start;
			pickActive();
		},
		internal: {
			attachRoot: (root) => {
				isAttached = true;
				follow();
				let frame = 0;
				let shown = store.get().active;
				const stopWatching = store.subscribe(() => {
					const { active } = store.get();
					if (active === shown) return;
					shown = active;
					if (Date.now() < heldUntil) return;
					// Once the adapter has marked the new line.
					cancelAnimationFrame(frame);
					frame = requestAnimationFrame(() => reveal(root));
				});
				return () => {
					isAttached = false;
					cancelAnimationFrame(frame);
					stopWatching();
					unfollow();
					unfollow = () => {};
				};
			},
			hold: () => {
				heldUntil = Date.now() + FOLLOW_PAUSE_MS;
			},
		},
	};
	return api;
}
