// Which captions show: the track chosen, its cues once its file loads, and the default track once there is one.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { CaptionTrack } from "../types";
import { createCueFiles } from "./captions";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;

const listOf = (items: string[]) => (items.length > 0 ? items.join(", ") : "none");

// An inline `captions={tracks.map(…)}` is a new array on every render: tracks count as new only when they differ.
function isSameTracks(next: CaptionTrack[] = [], previous: CaptionTrack[] = []): boolean {
	if (next.length !== previous.length) return false;
	return next.every((track, index) => {
		const other = previous[index];
		return track.locale === other?.locale && track.src === other.src && track.label === other.label;
	});
}

export function createCaptionControl(context: Context) {
	const { store } = context;
	const cueFiles = createCueFiles(() => context.options());
	let request = 0;
	let isAttached = false;
	let hasAppliedDefault = false;

	const set = (locale: string | null) => {
		const { captions } = store.get();
		const track = locale === null ? undefined : captions.find((caption) => caption.locale === locale);
		if (locale !== null && !track) {
			const offered = captions.map((caption) => `${caption.locale} (${caption.label})`);
			throw new Error(`No captions "${locale}". Captions: ${listOf(offered)}; null hides them.`);
		}
		const current = ++request;
		const file = track && cueFiles.fileFor(track);
		store.set({ caption: locale, cues: file?.cues ?? [] });
		if (!file || file.cues) return;
		file.loading
			.then((cues) => {
				if (current === request) store.set({ cues });
			})
			.catch((error: unknown) => {
				console.warn("[devultur] captions:", error);
				// Nothing to show: the menu says so instead of a track that shows nothing.
				if (current === request) store.set({ caption: null, cues: [] });
			});
	};

	// `defaultCaption` applies once, on the client, as soon as its track is offered: tracks can arrive after the player.
	const applyDefault = () => {
		const { defaultCaption } = context.options();
		if (!isAttached || hasAppliedDefault || !defaultCaption) return;
		if (!store.get().captions.some((track) => track.locale === defaultCaption)) return;
		hasAppliedDefault = true;
		set(defaultCaption);
	};

	return {
		set,
		toggle: () => {
			const { caption, captions } = store.get();
			if (caption) return set(null);
			const preferred = captions.find((track) => track.locale === context.options().defaultCaption) ?? captions[0];
			if (preferred) set(preferred.locale);
		},
		/** The video is in the page: captions can load from now on. */
		attach: () => {
			isAttached = true;
			applyDefault();
		},
		handleOptions: (options: VideoPlayerOptions, previous: VideoPlayerOptions) => {
			const isNewTracks = !isSameTracks(options.captions, previous.captions);
			const isNewAccess = options.token !== previous.token || options.sessionSecret !== previous.sessionSecret;
			if (isNewAccess) cueFiles.reset();
			if (isNewTracks) store.set({ captions: options.captions ?? [] });
			if (isNewTracks || isNewAccess) {
				// The track showing stays if it's still offered, from its file as it is now.
				const { caption } = store.get();
				const isStillOffered = options.captions?.some((track) => track.locale === caption);
				set(caption && isStillOffered ? caption : null);
			}
			if (isNewTracks || options.defaultCaption !== previous.defaultCaption) applyDefault();
		},
	};
}
