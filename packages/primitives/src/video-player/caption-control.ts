// Which captions show: the track chosen, its cues once its file loads, and the default track once there is one.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { CaptionTrack } from "../types";
import type { VttCue } from "../vtt-parser";
import { createCueFiles } from "./captions";
import { isSameOrigin } from "./origin";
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
	// Credentials only go to tracks on the source's own origin, as the source's own requests do.
	const cueFiles = createCueFiles((track) => {
		const { src, token, sessionSecret } = context.options();
		return src && isSameOrigin(track.src, src) ? { token, sessionSecret } : {};
	});
	let request = 0;
	let isAttached = false;
	let hasAppliedDefault = false;

	const noTrack = (locale: string) => {
		const offered = store.get().captions.map((caption) => `${caption.locale} (${caption.label})`);
		return new Error(`No captions "${locale}". Captions: ${listOf(offered)}; null hides them.`);
	};

	const set = (locale: string | null) => {
		const { captions } = store.get();
		const track = locale === null ? undefined : captions.find((caption) => caption.locale === locale);
		if (locale !== null && !track) throw noTrack(locale);
		const requestId = ++request;
		const file = track && cueFiles.fileFor(track);
		store.set({ caption: locale, cues: file?.cues ?? [] });
		if (!file || file.cues) return;
		file.loading
			.then((cues) => {
				if (requestId === request) store.set({ cues });
			})
			.catch((error: unknown) => {
				console.warn("[devultur] captions:", error);
				// Nothing to show: the menu says so instead of a track that shows nothing.
				if (requestId === request) store.set({ caption: null, cues: [] });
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
		/** The cues of `locale`'s track, from the same file the captions show, loading it if it hasn't. */
		cuesFor: (locale: string): Promise<VttCue[]> => {
			const track = store.get().captions.find((caption) => caption.locale === locale);
			if (!track) return Promise.reject(noTrack(locale));
			const file = cueFiles.fileFor(track);
			return file.cues ? Promise.resolve(file.cues) : file.loading;
		},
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
		// New credentials keep the files already loaded: they stay valid, and the next download uses them.
		handleOptions: (options: VideoPlayerOptions, previous: VideoPlayerOptions) => {
			const isNewTracks = !isSameTracks(options.captions, previous.captions);
			if (isNewTracks) {
				store.set({ captions: options.captions ?? [] });
				// The track showing stays if it's still offered, from its file as it is now.
				const { caption } = store.get();
				const isStillOffered = options.captions?.some((track) => track.locale === caption);
				set(caption && isStillOffered ? caption : null);
			}
			if (isNewTracks || options.defaultCaption !== previous.defaultCaption) applyDefault();
		},
	};
}
