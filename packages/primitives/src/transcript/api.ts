// The transcript's api: it follows a player (or the time and lines it's given), keeps the line playing in view, and
// seeks to a line when one is chosen.
import {
	createFocusRecovery,
	createRovingFocus,
	type FocusRecovery,
	type PrimitiveContext,
	type RovingFocus,
} from "@ui-sdk/core";
import { formatTime } from "../time";
import { captionIdentity } from "../video-player/captions";
import type { VideoPlayerController, VideoPlayerState } from "../video-player/video-player";
import type { VttCue } from "../vtt-parser";
import { createScrollFollow, reveal } from "./scroll";
import { lineAt, plainLine, resolveTranscriptLabels, type TranscriptOptions, type TranscriptState } from "./state";

export interface TranscriptApi {
	/** Seeks to the start of line `index` (0 is the first). Throws when its player isn't on the page. */
	seekToCue: (index: number) => void;
	/** For the parts and the agent bridge. Not for apps. */
	internal: {
		attachRoot: (root: HTMLElement) => () => void;
		/** A rendering adapter can defer focus until it commits its cue elements. */
		waitForRender: () => () => void;
		linesRendered: (cues: VttCue[], locale: string | null) => void;
		/** The viewer scrolled or moved through the lines: the playing line stops pulling the view for a while. */
		hold: () => void;
		/** Each line as an agent names it: its index, and its start and text. */
		items: () => { value: number; label: string }[];
		/** A line pressed: it seeks, or does nothing while the player it follows is away. */
		choose: (index: number) => void;
		/** One Tab stop for the lines, on the one playing until focus has been in the list; arrows move between them. */
		roving: RovingFocus;
		/** A focused line that leaves, like when shorter lines replace them, hands focus to the nearest line before it. */
		recovery: FocusRecovery;
	};
}

type Context = PrimitiveContext<TranscriptOptions, TranscriptState, string>;

const isSameCues = (next: readonly VttCue[], previous: readonly VttCue[]) =>
	next.length === previous.length &&
	next.every((cue, index) => {
		const other = previous[index];
		return cue.start === other?.start && cue.end === other.end && cue.text === other.text;
	});

export function createTranscriptApi(context: Context): TranscriptApi {
	const { store } = context;
	const scroll = createScrollFollow();
	let panel: HTMLElement | null = null;
	let pendingFocus: number | undefined;
	let rendered: Pick<TranscriptState, "cues" | "locale"> | null | undefined;
	const roving = createRovingFocus<TranscriptState, { value: number }>(context, {
		slot: "cue",
		key: "focused",
		// Tab lands on the line playing, like a list on its selected option.
		remember: false,
		preferred: (item) => item.key === String(store.get().active),
		claims: (state, item) => state.active < 0 || item.key === String(state.active),
		onItemsChange: restoreLineFocus,
	});
	function restoreLineFocus() {
		const { cues, locale } = store.get();
		if (pendingFocus === undefined || !cues.length) return;
		// Even the same file can remount every option if the keys include the locale.
		if (rendered !== undefined && (rendered?.cues !== cues || rendered.locale !== locale)) return;
		const lines = roving.items();
		// The adapter may still have the previous, longer list mounted. Let its
		// bind pass choose the surviving line instead of focusing a stale button.
		if (!lines.length || lines.some((line) => line.props.value >= cues.length)) return;
		const index = pendingFocus;
		pendingFocus = undefined;
		if (!panel?.matches(":focus")) return;
		const target = lines.filter((line) => line.props.value <= index).at(-1) ?? lines[0];
		target?.el.focus({ preventScroll: true });
		roving.check();
		if (panel && target?.el.matches(":focus")) reveal(panel, "auto", target.el);
	}

	// Hold focus in the listbox while the old buttons are absent. If the viewer
	// leaves the list, the new file must not take focus back.
	const holdLineFocus = () => {
		const focused = roving.items().find((line) => line.el.matches(":focus-within"));
		if (!focused || !panel) return;
		pendingFocus = focused.props.value;
		panel.focus({ preventScroll: true });
	};
	const recovery = createFocusRecovery<{ value: number }>({
		fallback: (lost) => {
			const lines = roving.items();
			return (lines.filter((line) => line.props.value < lost.props.value).at(-1) ?? lines[0])?.el;
		},
	});
	let time = context.options().currentTime ?? 0;
	let isAttached = false;
	let unfollow = () => {};
	// The track whose lines show or load (null: none, undefined: not picked yet), and the load that's current.
	let shownTrack: VideoPlayerState["captions"][number] | null | undefined;
	let request = 0;
	// The captions the player showed last: turning them off keeps their lines rather than jumping to the first track.
	let lastCaption: string | null = null;

	const pickActive = () => {
		const active = lineAt(store.get().cues, time);
		if (active !== store.get().active) store.set({ active });
	};
	const show = (cues: VttCue[], locale: string | null) => {
		// A track switch can briefly publish no track between requests. The list
		// keeps the viewer's position until a replacement binds or focus leaves.
		if (!cues.length) holdLineFocus();
		store.set({ cues, locale, isLoading: false, active: lineAt(cues, time) });
		// A shared file or a batched switch back can leave the committed list
		// unchanged. restoreLineFocus still waits if the new cues need a render.
		if (cues.length && pendingFocus !== undefined) queueMicrotask(restoreLineFocus);
	};

	const load = (player: VideoPlayerController, locale: string) => {
		const current = ++request;
		// Undefined once the player has gone; it shows no lines until one comes.
		const loading = player.cuesFor(locale);
		if (!loading) return show([], locale);
		holdLineFocus();
		store.set({ isLoading: true, locale, cues: [], active: -1 });
		loading
			.then((cues) => {
				if (current === request) show(cues, locale);
			})
			.catch((error: unknown) => {
				if (current !== request) return;
				// The player republishes unresolved tracks when their credentials change.
				console.warn("[devultur] transcript:", error);
				show([], locale);
			});
	};

	// The player's captions for the locale asked for: the ones it shows come from its state, others from their file,
	// which the player loads once for both.
	const followLines = (state: VideoPlayerState, player: VideoPlayerController) => {
		if (state.caption) lastCaption = state.caption;
		const hasLast = state.captions.some((caption) => caption.locale === lastCaption);
		const locale = context.options().locale ?? state.caption ?? (hasLast ? lastCaption : state.captions[0]?.locale);
		const offered = state.captions.find((caption) => caption.locale === locale);
		const track = offered ? captionIdentity(offered) : null;
		const isShowing = track !== null && state.caption === track.locale && state.cues.length > 0;
		const { isLoading, cues } = store.get();
		// Turning captions off keeps the same track. A different track clears the old lines while loading.
		if (track === shownTrack && !isShowing) return;
		if (track === shownTrack && !isLoading && state.cues === cues) return;
		// A cached file skips load(), but replacing its buttons still needs focus recovery.
		if (track !== shownTrack && isShowing) holdLineFocus();
		shownTrack = track;
		if (!track) {
			request++;
			return show([], null);
		}
		if (!isShowing) return load(player, track.locale);
		request++;
		show(state.cues, track.locale);
	};

	const follow = () => {
		unfollow();
		lastCaption = null;
		unfollow = () => {};
		shownTrack = undefined;
		request++;
		const { player } = context.options();
		if (!player) {
			time = context.options().currentTime ?? 0;
			return show(context.options().cues ?? [], null);
		}
		let isFirst = true;
		const sync = () => {
			// Undefined until the player attaches, and once it goes: a player that left keeps its lines, and one that
			// hasn't come yet shows none.
			const state = player.getState();
			const wasFirst = isFirst;
			isFirst = false;
			if (!state) {
				// The list still owns focus while the player is away. Ignore its late responses.
				shownTrack = undefined;
				request++;
				if (wasFirst) show([], null);
				if (store.get().isLoading) store.set({ isLoading: false });
				return;
			}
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
		const isNewTime = options.currentTime !== previous.currentTime;
		if (options.labels !== previous.labels) store.set({ labels: resolveTranscriptLabels(options.labels) });
		previous = options;
		if (!isAttached) return;
		if (isNewFollow) return follow();
		if (options.player) return;
		// The time a line chosen set stands until the app passes a new one.
		if (isNewTime) time = options.currentTime ?? 0;
		const cues = options.cues ?? [];
		if (!isSameCues(cues, store.get().cues)) return show(cues, null);
		pickActive();
	});
	context.onDestroy(() => unfollow());

	const api: TranscriptApi = {
		seekToCue: (asked) => {
			const { cues } = store.get();
			// The agent bridge lists a line's index as text, and passes it back that way.
			const index = typeof asked === "string" && /^\d+$/.test(asked) ? Number(asked) : asked;
			const cue = Number.isInteger(index) ? cues[index] : undefined;
			if (!cue) {
				const offered = cues.length > 0 ? `0 to ${cues.length - 1}` : "none";
				throw new Error(`No line ${asked}. Lines: ${offered}.`);
			}
			const { player, onSeek } = context.options();
			if (player && !player.getState()) throw new Error("The transcript's player isn't on the page: nothing to seek.");
			player?.seek(cue.start);
			onSeek?.(cue.start);
			// The line chosen plays now, before the player reports its time.
			time = cue.start;
			pickActive();
		},
		internal: {
			waitForRender: () => {
				rendered = null;
				return () => {
					rendered = undefined;
				};
			},
			linesRendered: (cues, locale) => {
				const current = store.get();
				if (!panel || cues !== current.cues || locale !== current.locale) return;
				rendered = { cues, locale };
				restoreLineFocus();
			},
			attachRoot: (root) => {
				panel = root;
				isAttached = true;
				follow();
				const stopScrolling = scroll.attach(root, {
					subscribe: (listener) => store.subscribe(listener),
					active: () => store.get().active,
					lines: () => store.get().cues,
				});
				return () => {
					isAttached = false;
					panel = null;
					pendingFocus = undefined;
					// A load still on the way lands nowhere.
					request++;
					stopScrolling();
					unfollow();
					unfollow = () => {};
				};
			},
			hold: scroll.hold,
			roving,
			recovery,
			choose: (index) => {
				const { player } = context.options();
				if (player && !player.getState()) return;
				api.seekToCue(index);
			},
			items: () =>
				store.get().cues.map((cue, index) => ({ value: index, label: `${formatTime(cue.start)} ${plainLine(cue)}` })),
		},
	};
	return api;
}
