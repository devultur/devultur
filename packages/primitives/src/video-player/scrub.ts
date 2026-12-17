// The seek bar's drag: the time it's dragged to shows, on the bar and in the time, until the gesture ends, and the video
// seeks there once, where the pointer or the held key comes up. Escape during a pointer drag puts the thumb back, as the
// slider does, and seeks nothing. The end comes from the pointer or the key, not the slider's commit, which a framework
// that renders the last value late never gets.
import type { PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Store = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>["store"];
/** What moves the bar: a pointer dragging or pressing the track (with its id), or a held key. */
export type ScrubGesture = { input: "pointer"; pointerId?: number } | { input: "key"; key?: string };
type Gesture = { release?: () => void; how: ScrubGesture; isCanceled: boolean; stopListening: () => void };

// Whether a move goes on with the live gesture: a key with a held key, or with a drag, which ends (or Escape puts
// back) where its pointer says; a pointer with its own pointer.
const isPartOf = (move: ScrubGesture, live: ScrubGesture) =>
	move.input === "key" || (live.input === "pointer" && move.pointerId === live.pointerId);

// Whether `event` ends `how`: its pointer coming up or going, a mouse whose release was lost (the slider ends its drag
// on a move with no button down), or its key coming up. Or ⌘ coming up: macOS sends no keyup for a key held with it.
function isEnd(event: Event, how: ScrubGesture): boolean {
	if (how.input === "key") {
		const { key } = event as KeyboardEvent;
		return how.key === undefined || key === how.key || key === "Meta";
	}
	const pointer = event as PointerEvent;
	if (how.pointerId !== undefined && pointer.pointerId !== how.pointerId) return false;
	if (event.type === "pointermove") return pointer.pointerType === "mouse" && pointer.buttons === 0;
	return true;
}

const ENDS: Record<ScrubGesture["input"], readonly string[]> = {
	pointer: ["pointerup", "pointercancel", "pointermove"],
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
			ended?.release?.();
			const { scrub } = store.get();
			if (!ended || scrub === null) return;
			if (!ended.isCanceled) seek(scrub);
			if (store.get().scrub !== null) store.set({ scrub: null });
		}, 0);
	};

	const start = (doc: Document, how: ScrubGesture): Gesture => {
		// Capture survives a parent stopping propagation. Also listen on the
		// way back for a gesture started by the slider's last move on release.
		// Both paths schedule the same deferred end after the slider settles.
		const ends: EventTarget = doc.defaultView ?? doc;
		const phases = how.input === "pointer" ? [true, false] : [true];
		let frame: number | undefined;
		const handleEnd = (event: Event) => {
			// The slider batches moves in a frame. A stopped pointerup cannot
			// flush that frame from its document listener. Wait for the sample
			// before committing, even when it is the first move on the thumb.
			if (
				event.type === "pointermove" &&
				how.input === "pointer" &&
				(event as PointerEvent).pointerId === how.pointerId &&
				!isEnd(event, how)
			) {
				if (frame === undefined)
					frame = doc.defaultView?.requestAnimationFrame(() => {
						frame = undefined;
					});
				return;
			}
			if (!isEnd(event, how)) return;
			if (frame === undefined || event.eventPhase === event.BUBBLING_PHASE) return end();
			doc.defaultView?.cancelAnimationFrame(frame);
			frame = doc.defaultView?.requestAnimationFrame(() => {
				frame = undefined;
				end();
			});
		};
		// The slider stops Escape from going further: it's heard on the way down.
		const handleEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !gesture) return;
			gesture.isCanceled = true;
			end();
		};
		if (how.input === "pointer") doc.addEventListener("keydown", handleEscape, true);
		for (const type of ENDS[how.input]) {
			for (const capture of phases) ends.addEventListener(type, handleEnd, capture);
		}
		doc.defaultView?.addEventListener("blur", end);
		return {
			how,
			isCanceled: false,
			stopListening: () => {
				if (frame !== undefined) doc.defaultView?.cancelAnimationFrame(frame);
				doc.removeEventListener("keydown", handleEscape, true);
				for (const type of ENDS[how.input]) {
					for (const capture of phases) ends.removeEventListener(type, handleEnd, capture);
				}
				doc.defaultView?.removeEventListener("blur", end);
			},
		};
	};

	return {
		// A press on the thumb can start and finish before the slider sends a value.
		beginPointer(pointerId: number, release: () => void) {
			const doc = documentOf();
			if (!doc || gesture?.how.input === "pointer") return;
			if (gesture) finish();
			gesture = start(doc, { input: "pointer", pointerId });
			gesture.release = release;
		},
		/** The seek bar is moved to `seconds`. */
		to: (seconds: number, how: ScrubGesture) => {
			// Another input or pointer moves it: the gesture before lost its end, like a keyup that never came.
			if (gesture && !isPartOf(how, gesture.how)) finish();
			const doc = documentOf();
			if (!gesture && doc) gesture = start(doc, how);
			store.set({ scrub: seconds });
		},
		stop: () => {
			finish();
		},
	};
}
