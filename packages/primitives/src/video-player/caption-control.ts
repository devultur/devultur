// Which captions show: the state's `caption` (chosen in a part, through the api, or the `caption` option), its cues once
// its file loads, and `defaultCaption` once its track is offered.
import { createChange, type PrimitiveContext } from "@ui-sdk/core";
import type { CaptionTrack } from "../types";
import type { VttCue } from "../vtt-parser";
import { createCueFiles, relabelTrack } from "./captions";
import { isSameOrigin } from "./origin";
import { detailsOf, type VideoPlayerChangeOptions, type VideoPlayerOptions, type VideoPlayerState } from "./state";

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

// Compare the credentials each request actually receives, including when the video changes origin.
function accessFor(url: string, { src, token, sessionSecret }: VideoPlayerOptions) {
	return src && isSameOrigin(url, src) ? { token, sessionSecret } : {};
}

export function createCaptionControl(context: Context) {
	const { store } = context;
	const change = createChange(context);
	const cueFiles = createCueFiles((track) => accessFor(track.src, context.options()));
	let request = 0;
	let isAttached = false;
	let hasAppliedDefault = false;
	// The captions whose cues show or load; undefined until the video is on the page.
	let shown: string | null | undefined;

	const noTrack = (locale: string) => {
		const offered = store.get().captions.map((caption) => `${caption.locale} (${caption.label})`);
		return new Error(`No captions "${locale}". Captions: ${listOf(offered)}; null hides them.`);
	};

	// The cues of `locale`'s track, from its file as it is now.
	const showCues = (locale: string | null) => {
		shown = locale;
		const requestId = ++request;
		const track = locale === null ? undefined : store.get().captions.find((caption) => caption.locale === locale);
		const file = track && cueFiles.fileFor(track);
		store.set({ cues: file?.cues ?? [] });
		if (!file || file.cues) return;
		file.loading
			.then((cues) => {
				if (requestId === request) store.set({ cues });
			})
			.catch((error: unknown) => {
				if (requestId !== request) return;
				console.warn("[devultur] captions:", error);
				// Nothing to show: the menu says so instead of a track that shows nothing.
				change("caption", null, { reason: "media" });
			});
	};
	// Subscribed before the parts and any transcript: they never see a caption with the last one's cues.
	const unsubscribe = store.subscribe(() => {
		const { caption } = store.get();
		if (isAttached && caption !== shown) showCues(caption);
	});
	context.onDestroy(() => {
		// A late failure must not clear the controlled caption of a replacement player.
		request++;
		unsubscribe();
	});

	const set = (locale: string | null, options?: VideoPlayerChangeOptions) => {
		if (locale !== null && !store.get().captions.some((track) => track.locale === locale)) throw noTrack(locale);
		change("caption", locale, detailsOf(options));
	};

	// `defaultCaption` applies once, on the client, as soon as its track is offered: tracks can arrive after the player.
	// A `caption` option decides instead.
	const applyDefault = () => {
		const { defaultCaption, caption } = context.options();
		if (!isAttached || hasAppliedDefault || !defaultCaption || caption !== undefined) return;
		if (!store.get().captions.some((track) => track.locale === defaultCaption)) return;
		hasAppliedDefault = true;
		store.set({ caption: defaultCaption });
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
		toggle: (options?: VideoPlayerChangeOptions) => {
			const { caption, captions } = store.get();
			if (caption) return set(null, options);
			const preferred = captions.find((track) => track.locale === context.options().defaultCaption) ?? captions[0];
			if (preferred) set(preferred.locale, options);
		},
		/** The video is in the page: captions can load from now on. */
		attach: () => {
			isAttached = true;
			applyDefault();
			const { caption } = store.get();
			if (caption !== shown) showCues(caption);
		},
		handleOptions: (options: VideoPlayerOptions, previous: VideoPlayerOptions) => {
			const isNewTracks = !isSameTracks(options.captions, previous.captions);
			const isNewAccess =
				options.token !== previous.token ||
				options.sessionSecret !== previous.sessionSecret ||
				options.src !== previous.src;
			if (!isNewTracks && !isNewAccess && options.defaultCaption === previous.defaultCaption) return;
			const tracks = isNewTracks ? (options.captions ?? []) : store.get().captions;
			const refreshed = new Set<CaptionTrack>();
			if (isNewAccess) {
				const needsNewAccess = (url: string) => {
					const before = accessFor(url, previous);
					const after = accessFor(url, options);
					return before.token !== after.token || before.sessionSecret !== after.sessionSecret;
				};
				cueFiles.invalidatePending(needsNewAccess);
				for (const track of tracks) {
					if (needsNewAccess(track.src) && !cueFiles.hasLoaded(track)) refreshed.add(track);
				}
			}
			if (isNewTracks || refreshed.size) {
				// Keep the player's existing track while another locale changes. A renewed
				// track gets a new identity so every linked transcript retries exactly once.
				const current = store.get().captions;
				const captions = tracks.map((track) => {
					if (refreshed.has(track)) return { ...track };
					const known = current.find((item) => item.locale === track.locale);
					return known && known.src === track.src ? relabelTrack(known, track.label) : { ...track };
				});
				// Subscribers must never see a replacement URL paired with the previous file's lines.
				store.set(isNewTracks ? { captions, cues: [] } : { captions });
				// The track showing stays if it's still offered, from its file as it is now; one that isn't stops showing.
				// A controlled one comes with these options, before `sync` writes it.
				const caption = options.caption !== undefined ? options.caption : store.get().caption;
				const isStillOffered = options.captions?.some((track) => track.locale === caption);
				if (isNewTracks && caption && !isStillOffered) change("caption", null, { reason: "media" });
				// A controlled `caption` still names it: it shows nothing.
				const selected = store.get().caption;
				if (isAttached && (isNewTracks || tracks.some((track) => track.locale === selected && refreshed.has(track))))
					showCues(selected);
			}
			if (isNewTracks || options.defaultCaption !== previous.defaultCaption) applyDefault();
		},
	};
}
