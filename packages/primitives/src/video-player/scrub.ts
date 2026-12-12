// The seek bar's drag: the time it's dragged to shows, on the bar and in the time, until the gesture ends, and the video
// seeks there once. It ends with the pointer or key that ends it, after the slider has handled it, and not through the
// slider's commit, which a framework that renders the last value late never gets. A drag back to where it began, which
// Escape does too, changes nothing.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Store = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>["store"];
/** What moves the bar: a pointer dragging or pressing the track, or a held key. */
export type ScrubInput = "pointer" | "key";
type Gesture = { from: number; stopListening: () => void };

const ENDS: Record<ScrubInput, readonly string[]> = { pointer: ["pointerup", "pointercancel"], key: ["keyup"] };
// The seek bar's step: a drag that ends within it of where it began changes nothing.
const STEP_SECONDS = 1;

export function createScrub(store: Store, seek: (seconds: number) => void) {
	let gesture: Gesture | null = null;
	let endTimer: ReturnType<typeof setTimeout> | undefined;

	const settle = ({ from }: Gesture) => {
		const { scrub } = store.get();
		if (scrub === null) return;
		if (Math.abs(scrub - from) >= STEP_SECONDS) seek(scrub);
		if (store.get().scrub !== null) store.set({ scrub: null });
	};

	const finish = () => {
		const ended = gesture;
		if (!ended) return null;
		ended.stopListening();
		gesture = null;
		clearTimeout(endTimer);
		return ended;
	};

	// After the slider's own handling of the same event, which may move the bar a last time and commit.
	const end = () => {
		clearTimeout(endTimer);
		endTimer = setTimeout(() => {
			const ended = finish();
			if (ended) settle(ended);
		}, 0);
	};

	const start = (doc: Document, input: ScrubInput): Gesture => {
		const view = doc.defaultView;
		// Escape puts a dragged thumb back and ends the drag before the pointer comes up. The slider stops it from going
		// further: it's heard on the way down.
		const handleEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") end();
		};
		doc.addEventListener("keydown", handleEscape, true);
		for (const type of ENDS[input]) doc.addEventListener(type, end);
		view?.addEventListener("blur", end);
		return {
			from: store.get().currentTime,
			stopListening: () => {
				doc.removeEventListener("keydown", handleEscape, true);
				for (const type of ENDS[input]) doc.removeEventListener(type, end);
				view?.removeEventListener("blur", end);
			},
		};
	};

	return {
		/** The seek bar is moved to `seconds` by `input`. */
		to: (seconds: number, input: ScrubInput) => {
			if (!gesture && typeof document !== "undefined") gesture = start(document, input);
			store.set({ scrub: seconds });
		},
		stop: () => {
			finish();
		},
	};
}
