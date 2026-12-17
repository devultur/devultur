import { isRTL, type PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Store = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>["store"];
export type ScrubGesture = { input: "pointer"; pointerId?: number } | { input: "key"; key?: string };
type Gesture = { stop: () => void };

// The thumb can be grabbed off-center. Read the track once so moves never force layout.
function position(control: HTMLElement, down: PointerEvent, duration: number, time: number) {
	const track = control.querySelector<HTMLElement>('[data-slot="slider-track"]') ?? control;
	const { left, width } = track.getBoundingClientRect();
	if (!width) return;
	const rtl = isRTL(track);
	const seconds = (x: number) => {
		const fraction = (x - left) / width;
		return (rtl ? 1 - fraction : fraction) * duration;
	};
	const thumb = (down.target as Element | null)?.closest('[data-slot="slider-thumb"]');
	const offset = thumb ? seconds(down.clientX) - time : 0;
	const at = (x: number) => Math.max(0, Math.min(Math.floor(duration), Math.round(seconds(x) - offset)));
	return { at, thumb };
}

export function createScrub(store: Store, seek: (seconds: number) => void, documentOf: () => Document | undefined) {
	let gesture: Gesture | undefined;

	function finish(shouldCommit = true) {
		if (!gesture) return;
		const { stop } = gesture;
		gesture = undefined;
		stop();
		const { scrub } = store.get();
		if (scrub === null) return;
		if (shouldCommit) seek(scrub);
		if (!gesture) store.set({ scrub: null });
	}

	function beginPointer(down: PointerEvent, control: HTMLElement) {
		const { duration, currentTime } = store.get();
		if (!(duration > 0) || down.button !== 0 || (!down.isPrimary && down.pointerType !== "mouse")) return;
		const travel = position(control, down, duration, currentTime);
		if (!travel) return;
		finish(false);
		const doc = control.ownerDocument;
		const view = doc.defaultView;
		const id = down.pointerId;
		const end = () => finish();
		const release = (event: PointerEvent) => {
			if (event.pointerId === id) finish();
		};
		const move = (event: PointerEvent) => {
			if (event.pointerId !== id) return;
			if (event.buttons === 0 && event.pointerType !== "touch") return finish();
			const next = travel.at(event.clientX);
			if (store.get().scrub !== next) store.set({ scrub: next });
		};
		const handleEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			finish(false);
		};
		function stop() {
			doc.removeEventListener("pointermove", move, true);
			doc.removeEventListener("pointerup", release, true);
			doc.removeEventListener("pointercancel", release, true);
			doc.removeEventListener("keydown", handleEscape, true);
			view?.removeEventListener("blur", end);
			if (control.hasPointerCapture?.(id)) control.releasePointerCapture(id);
		}
		gesture = { stop };
		// Finish in capture. A parent may stop release before it reaches document in bubble.
		doc.addEventListener("pointermove", move, true);
		doc.addEventListener("pointerup", release, true);
		doc.addEventListener("pointercancel", release, true);
		doc.addEventListener("keydown", handleEscape, true);
		view?.addEventListener("blur", end);
		try {
			control.setPointerCapture?.(id);
		} catch {
			// Document listeners still cover a pointer the browser could not capture.
		}
		if (!travel.thumb) store.set({ scrub: travel.at(down.clientX) });
		control.querySelector<HTMLElement>('input[type="range"]')?.focus({ preventScroll: true });
	}

	function to(seconds: number, how: ScrubGesture) {
		if (how.input === "pointer" && !gesture) return seek(seconds);
		if (how.input === "key" && !gesture) {
			const doc = documentOf();
			const target: EventTarget | undefined = doc?.defaultView ?? doc;
			const endKey = (event: Event) => {
				const key = (event as KeyboardEvent).key;
				if (!how.key || key === how.key || key === "Meta") finish();
			};
			const end = () => finish();
			target?.addEventListener("keyup", endKey, true);
			doc?.defaultView?.addEventListener("blur", end);
			gesture = {
				stop() {
					target?.removeEventListener("keyup", endKey, true);
					doc?.defaultView?.removeEventListener("blur", end);
				},
			};
		}
		store.set({ scrub: seconds });
	}

	return { beginPointer, to, stop: () => finish(false) };
}
