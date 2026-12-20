import { dragThreshold, isRTL, type PrimitiveContext } from "@ui-sdk/core";
import type { VideoPlayerOptions, VideoPlayerState } from "./state";

type Store = PrimitiveContext<VideoPlayerOptions, VideoPlayerState, string>["store"];
export type ScrubGesture = { input: "pointer"; pointerId?: number } | { input: "key"; key?: string };
type Gesture = { input: ScrubGesture["input"]; control?: HTMLElement; stop: () => void };

function isDisabled(control: HTMLElement) {
	return control.hasAttribute("data-disabled") || !!control.querySelector('input[type="range"]:disabled');
}

function markDrag(control: HTMLElement) {
	const parts = [
		control.closest('[data-slot="slider"]'),
		control,
		...control.querySelectorAll(
			'[data-slot="slider-track"], [data-slot="slider-indicator"], [data-slot="slider-thumb"]',
		),
	];
	for (const part of parts) part?.setAttribute("data-dragging", "");
	return () => {
		for (const part of parts) part?.removeAttribute("data-dragging");
	};
}

// A drag can still generate a click. Keep ordinary taps and keyboard activation intact.
function suppressDragClick(doc: Document, id: number, waitingForRelease: boolean) {
	const view = doc.defaultView;
	if (!view) return;
	const controller = new view.AbortController();
	const options = { capture: true, signal: controller.signal };
	const clear = () => controller.abort();
	const expire = () => view.setTimeout(clear, 0);
	doc.addEventListener(
		"click",
		(event) => {
			if (!event.detail || ("pointerId" in event && event.pointerId !== id && event.pointerId !== 0)) return;
			event.preventDefault();
			event.stopPropagation();
			clear();
		},
		options,
	);
	const clearPointer = (event: PointerEvent) => {
		if (event.pointerId === id) clear();
	};
	doc.addEventListener("pointerdown", clearPointer, options);
	if (!waitingForRelease) return expire();
	// A canceled pointer can disappear without a corresponding release.
	const timeout = view.setTimeout(clear, 5000);
	controller.signal.addEventListener("abort", () => view.clearTimeout(timeout), { once: true });
	doc.addEventListener(
		"pointerup",
		(event) => {
			if (event.pointerId === id) expire();
		},
		options,
	);
	doc.addEventListener("pointercancel", clearPointer, options);
	view.addEventListener("blur", clear, options);
}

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
		const { stop, control } = gesture;
		if (control && isDisabled(control)) shouldCommit = false;
		gesture = undefined;
		stop();
		const { scrub } = store.get();
		if (scrub === null) return;
		if (shouldCommit) seek(scrub);
		if (!gesture) store.set({ scrub: null });
	}

	function watchControl(control: HTMLElement | null) {
		if (!control) return;
		return () => {
			if (gesture?.control === control) finish(false);
		};
	}

	// The form may have changed since the slider mounted. Only observe while an input owns the preview.
	function watchDisabled(control?: HTMLElement) {
		if (!control) return;
		const observer = new MutationObserver((changes) => {
			if (gesture?.control !== control) return;
			if (!control.isConnected || isDisabled(control)) return finish(false);
			if (changes.some((change) => change.type === "childList")) watchAncestors();
		});
		// Follow only the path to the active control. A form may move it into a
		// disabled fieldset during the gesture.
		function watchAncestors() {
			if (!control) return;
			observer.disconnect();
			observer.observe(control, { attributes: true, attributeFilter: ["data-disabled"] });
			const input = control.querySelector('input[type="range"]');
			if (input) observer.observe(input, { attributes: true, attributeFilter: ["disabled"] });
			for (let ancestor = control.parentElement; ancestor; ancestor = ancestor.parentElement) {
				const isFieldset = ancestor.localName === "fieldset";
				observer.observe(
					ancestor,
					isFieldset ? { childList: true, attributes: true, attributeFilter: ["disabled"] } : { childList: true },
				);
			}
		}
		watchAncestors();
		return () => observer.disconnect();
	}

	function beginPointer(down: PointerEvent, control: HTMLElement, displayedTime?: number) {
		const { duration, currentTime } = store.get();
		if (isDisabled(control)) return;
		if (!(duration > 0) || down.button !== 0 || (!down.isPrimary && down.pointerType !== "mouse")) return;
		// Two presses can happen before the framework renders the first preview.
		const visibleTime = displayedTime ?? currentTime;
		const travel = position(control, down, duration, visibleTime);
		if (!travel) return;
		finish(false);
		const doc = control.ownerDocument;
		const view = doc.defaultView;
		const id = down.pointerId;
		const unwatch = watchDisabled(control);
		const clearDrag = markDrag(control);
		let hasDragged = false;
		const handlePress = (event: PointerEvent) => {
			if (event.button !== 0 || (!event.isPrimary && event.pointerType !== "mouse")) return;
			if (event.pointerType !== down.pointerType) return;
			finish(false);
		};
		const end = () => finish();
		const release = (event: PointerEvent) => {
			if (event.pointerId === id && hasDragged && event.type === "pointerup") suppressDragClick(doc, id, false);
			if (event.pointerId === id) finish();
		};
		const move = (event: PointerEvent) => {
			if (event.pointerId !== id) return;
			if (event.buttons === 0 && event.pointerType !== "touch") return finish();
			if (isDisabled(control)) return finish(false);
			hasDragged ||=
				Math.abs(event.clientX - down.clientX) >= dragThreshold ||
				Math.abs(event.clientY - down.clientY) >= dragThreshold;
			const next = travel.at(event.clientX);
			if (store.get().scrub !== next) store.set({ scrub: next });
		};
		const handleEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			suppressDragClick(doc, id, true);
			finish(false);
		};
		function stop() {
			unwatch?.();
			clearDrag();
			doc.removeEventListener("pointerdown", handlePress, true);
			doc.removeEventListener("pointermove", move, true);
			doc.removeEventListener("pointerup", release, true);
			doc.removeEventListener("pointercancel", release, true);
			doc.removeEventListener("keydown", handleEscape, true);
			view?.removeEventListener("blur", end);
			if (control.hasPointerCapture?.(id)) control.releasePointerCapture(id);
		}
		gesture = { input: "pointer", stop, control };
		doc.addEventListener("pointerdown", handlePress, true);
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
		store.set({ scrub: travel.thumb ? visibleTime : travel.at(down.clientX) });
		control.querySelector<HTMLElement>('input[type="range"]')?.focus({ preventScroll: true });
	}

	function to(seconds: number, how: ScrubGesture, control?: HTMLElement) {
		if (!(store.get().duration > 0) || (control && isDisabled(control))) return;
		if (gesture?.input === "key" && how.input !== "key") finish(false);
		if (how.input === "pointer" && !gesture) return seek(seconds);
		if (how.input === "key" && gesture?.input !== "pointer") {
			gesture?.stop();
			const unwatch = watchDisabled(control);
			const doc = control?.ownerDocument ?? documentOf();
			const target: EventTarget | undefined = doc?.defaultView ?? doc;
			const endKey = (event: Event) => {
				const key = (event as KeyboardEvent).key;
				if (!how.key || key === how.key || key === "Meta") finish();
			};
			const end = () => finish();
			target?.addEventListener("keyup", endKey, true);
			doc?.defaultView?.addEventListener("blur", end);
			gesture = {
				input: "key",
				control,
				stop() {
					unwatch?.();
					target?.removeEventListener("keyup", endKey, true);
					doc?.defaultView?.removeEventListener("blur", end);
				},
			};
		}
		store.set({ scrub: seconds });
	}

	return { watchControl, beginPointer, to, stop: () => finish(false) };
}
