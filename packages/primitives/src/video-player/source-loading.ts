// The source in the <video>: loading it, loading it again with new credentials after a fatal error, and picking up
// where it was. One per player.
import type { PrimitiveContext } from "@ui-sdk/core";
import { type AttachedSource, attachSource, type MediaAccess } from "./media-source";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Context = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>;
type Engine = Parameters<typeof attachSource>[1]["onEngine"];

const ignore = () => {};

// Where a reloaded source picks up, and whether it plays on. `time` is unknown when it was at the start: `initialTime`,
// if any, decides then.
type Resume = { time?: number; shouldPlay: boolean };

const isSameAccess = (options: VideoPlayerOptions, access: MediaAccess) =>
	options.token === access.token && options.sessionSecret === access.sessionSecret;

export interface SourceLoadingOptions {
	/** The <video> the source goes into, once there is one. */
	video: () => HTMLVideoElement | null;
	/** A source starts loading: nothing plays. */
	onLoad: () => void;
	/** The HLS engine of the source, or null once it goes. */
	onEngine: Engine;
}

export function createSourceLoading(context: Context, { video, onLoad, onEngine }: SourceLoadingOptions) {
	const { store } = context;
	let source: AttachedSource | null = null;
	let stopResuming = () => {};
	// Where a reloaded source picks up, and whether it plays on, until its metadata is in.
	let pendingResume: Resume | null = null;
	// The credentials the source loaded with, and whether it stopped: after a fatal error hls.js loads nothing more, and
	// what may still play is what it had buffered.
	let loadedAccess: MediaAccess = {};
	let isStopped = false;
	// The load that's current: a reload scheduled for an earlier one doesn't run.
	let loadId = 0;

	// Picks up once the reloaded source's metadata is in: where it was, or where a seek meanwhile moved it, playing again
	// if it was.
	const resumeAt = (element: HTMLVideoElement, resume: Resume) => {
		pendingResume = resume;
		const pickUp = () => {
			const { time, shouldPlay } = pendingResume ?? resume;
			pendingResume = null;
			if (time === undefined) {
				if (shouldPlay) element.play().catch(ignore);
				return;
			}
			element.currentTime = time;
			// Over the `initialTime` the metadata may have just applied, before any timeupdate.
			store.set({ currentTime: element.currentTime });
			if (shouldPlay) element.play().catch(ignore);
		};
		element.addEventListener("loadedmetadata", pickUp, { once: true });
		stopResuming = () => {
			pendingResume = null;
			element.removeEventListener("loadedmetadata", pickUp);
		};
	};

	const load = (resume?: Resume) => {
		source?.detach();
		source = null;
		stopResuming();
		isStopped = false;
		const id = ++loadId;
		onLoad();
		// Nothing of the previous source carries over: loading another stops the element without the events that would
		// say so (the controls show again), and its renditions, choice of one and error belong to it.
		store.set({
			playing: false,
			// A source reloaded with new credentials picks up where it was; any other load starts it over.
			...(resume ? {} : { started: false }),
			idle: false,
			currentTime: resume?.time ?? 0,
			scrub: null,
			duration: 0,
			buffered: 0,
			playbackError: null,
			qualities: [],
			quality: -1,
		});
		const { src, token, sessionSecret } = context.options();
		loadedAccess = { token, sessionSecret };
		const element = video();
		if (!element || !src) return;
		if (resume && (resume.time !== undefined || resume.shouldPlay)) resumeAt(element, resume);
		source = attachSource(element, {
			src,
			access: () => context.options(),
			onQualities: (qualities, quality) => store.set({ qualities, quality }),
			onQuality: (quality) => store.set({ quality }),
			onError: (error) => {
				if (error.fatal) isStopped = true;
				// Credentials that arrived while the refused request was on its way: load again with them, after hls.js's
				// own error handling and the app's `onError`, whatever it does.
				if (error.fatal && !isSameAccess(context.options(), loadedAccess)) {
					queueMicrotask(() => {
						if (id === loadId && isStopped) reload();
					});
				}
				store.set({ playbackError: error });
				context.options().onError?.(error);
			},
			onEngine,
		});
	};

	// Loads the stopped source again with the newest credentials, from where it was (or was about to pick up), playing
	// if it was.
	const reload = () => {
		const { currentTime, playing } = store.get();
		// At the start (nothing played yet), `initialTime`, if any, decides where.
		load(pendingResume ?? { time: currentTime > 0 ? currentTime : undefined, shouldPlay: playing });
	};

	return {
		load: () => load(),
		/**
		 * The viewer's play or pause while a reload is on its way decides whether it plays on: from the element's events,
		 * and from the api, since a pause of the element the load already paused fires none.
		 */
		followPlayIntent: (shouldPlay: boolean) => {
			if (pendingResume) pendingResume = { ...pendingResume, shouldPlay };
		},
		/** A reloaded source is on its way back to where it was: the time it reports until then is not the viewer's. */
		isResuming: () => pendingResume !== null,
		/** The source stopped (a fatal error): frames that still play come from its buffer, and its error stays. */
		isStopped: () => isStopped,
		/** Seeks `element`; a source reloading picks up there instead of where it was. Returns the time to show. */
		seek: (element: HTMLVideoElement, time: number) => {
			if (pendingResume) pendingResume = { ...pendingResume, time };
			element.currentTime = time;
			return pendingResume?.time ?? element.currentTime;
		},
		/**
		 * New credentials apply at hls.js's next request, its own retries included. Only a source that stopped (a fatal
		 * error, like a refused token) loads again with them; a lesser error is likely over with them, and hls.js reports
		 * it again if not.
		 */
		takeNewAccess: () => {
			if (isStopped) return reload();
			if (store.get().playbackError) store.set({ playbackError: null });
		},
		setQuality: (level: number) => source?.setQuality(level),
		/** The <video> left: its source goes with it. */
		detach: () => {
			source?.detach();
			source = null;
		},
		stop: () => {
			stopResuming();
			source?.detach();
		},
	};
}
