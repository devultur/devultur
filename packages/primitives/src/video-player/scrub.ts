// The seek bar's drag: the time it's dragged to shows, on the bar and in the time, until the gesture ends, and the video
// seeks there once, where the pointer or the held key comes up. Escape during a pointer drag puts the thumb back, as the
// slider does, and seeks nothing. The end comes from the pointer or the key, not the slider's commit, which a framework
// that renders the last value late never gets.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Store = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>["store"];
/** What moves the bar: a pointer dragging or pressing the track (with its id), or a held key. */
export type ScrubGesture = { input: "pointer" | "key"; pointerId?: number };
type Gesture = { isCanceled: boolean; stopListening: () => void };

const ENDS: Record<ScrubGesture["input"], readonly string[]> = {
	pointer: ["pointerup", "pointercancel"],
	key: ["keyup"],
};

export function createScrub(store: Store, seek: (seconds: number) => void, documentOf: () => Document | undefined) {
	let gesture: Gesture | null = null;
	let endTimer: ReturnType<typeof setTimeout> | undefined;

	const finish = () => {
		const ended = gesture;
		if (!ended) return null;
		ended.stopListening();
		gesture = null;
		clearTimeout(endTimer);
		return ended;
	};

	// After the slider's own handling of the same event, which may move the bar a last time.
	const end = () => {
		clearTimeout(endTimer);
		endTimer = setTimeout(() => {
			const ended = finish();
			const { scrub } = store.get();
			if (!ended || scrub === null) return;
			if (!ended.isCanceled) seek(scrub);
			if (store.get().scrub !== null) store.set({ scrub: null });
		}, 0);
	};

	const start = (doc: Document, { input, pointerId }: ScrubGesture): Gesture => {
		const view = doc.defaultView;
		// Another finger coming up leaves this one dragging.
		const handleEnd = (event: Event) => {
			const isOtherPointer = pointerId !== undefined && "pointerId" in event && event.pointerId !== pointerId;
			if (!isOtherPointer) end();
		};
		// The slider stops Escape from going further: it's heard on the way down.
		const handleEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !gesture) return;
			gesture.isCanceled = true;
			end();
		};
		if (input === "pointer") doc.addEventListener("keydown", handleEscape, true);
		for (const type of ENDS[input]) doc.addEventListener(type, handleEnd);
		view?.addEventListener("blur", end);
		return {
			isCanceled: false,
			stopListening: () => {
				doc.removeEventListener("keydown", handleEscape, true);
				for (const type of ENDS[input]) doc.removeEventListener(type, handleEnd);
				view?.removeEventListener("blur", end);
			},
		};
	};

	return {
		/** The seek bar is moved to `seconds`. */
		to: (seconds: number, how: ScrubGesture) => {
			const doc = documentOf();
			if (!gesture && doc) gesture = start(doc, how);
			store.set({ scrub: seconds });
		},
		stop: () => {
			finish();
		},
	};
}
