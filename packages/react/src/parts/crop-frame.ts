import {
	type PointerEventHandler,
	type ReactElement,
	type PointerEvent as ReactPointerEvent,
	useLayoutEffect,
	useState,
} from "react";
import { flushSync } from "react-dom";

// UI SDK beta.25 schedules its box preview on the element's window and flushes
// it on the document's bubbling pointerup. A controlled editor may disappear
// earlier, in its own pointerup handler. Give only this gesture a frame handle
// we can drain before that handler. No global DOM methods are modified.
function withValue<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): T {
	return new Proxy(target, {
		get(object, property) {
			if (property === key) return value;
			const original = Reflect.get(object, property, object);
			return typeof original === "function" ? original.bind(object) : original;
		},
	});
}

export function cropFrame(element: HTMLElement, interrupted: () => boolean, pan = false) {
	const doc = element.ownerDocument;
	const view = doc.defaultView;
	if (!view) return;
	let pending: FrameRequestCallback | undefined;
	let id = 0;
	const request = (callback: FrameRequestCallback) => {
		pending = callback;
		id = view.requestAnimationFrame((time) => {
			pending = undefined;
			// The owner can close from any ancestor in the same animation frame.
			if (interrupted()) flushSync(() => callback(time));
			else callback(time);
		});
		return id;
	};
	const clock = withValue(view, "requestAnimationFrame", request);
	// Keep the SDK's own release callback for a root that stops propagation
	// before the document can receive the event.
	let onUp: EventListener | undefined;
	const localDocument = withValue(
		withValue(doc, "defaultView", clock),
		"addEventListener",
		(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
			if (type === "pointerup" && typeof listener === "function") onUp = listener;
			doc.addEventListener(type, listener, options);
		},
	);
	// Frame mode installs listeners on the viewport itself. Preserve the SDK's
	// cleanup identity when wrapping the controlled pointermove listener.
	let move: EventListener | undefined;
	let original: EventListener | undefined;
	const local = withValue(element, "ownerDocument", localDocument);
	const viewport = withValue(
		withValue(
			local,
			"addEventListener",
			(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
				if (type === "pointerup" && typeof listener === "function") onUp = listener;
				if (type === "pointermove" && typeof listener === "function") {
					original = listener;
					move = (event) =>
						interrupted() ? flushSync(() => listener.call(element, event)) : listener.call(element, event);
					return element.addEventListener(type, move, options);
				}
				element.addEventListener(type, listener, options);
			},
		),
		"removeEventListener",
		(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
			element.removeEventListener(type, listener === original && move ? move : listener, options);
		},
	);
	return {
		element: pan ? viewport : local,
		finish(event: PointerEvent) {
			onUp?.call(doc, event);
		},
		flush(retain: () => void) {
			const callback = pending;
			pending = undefined;
			if (callback) view.cancelAnimationFrame(id);
			// A key may share this batch with pointerup even without another move.
			flushSync(() => {
				retain();
				callback?.(view.performance.now());
			});
		},
	};
}

type Frame = NonNullable<ReturnType<typeof cropFrame>>;
type Resume = () => void;
const targets = new WeakMap<object, () => Resume>();

// Flush the controlled selection, but leave the existing React element in
// place until pointerup has reached the listeners on its propagation path.
export function releaseFrame(instance: object, root: Element | null | undefined, event: PointerEvent, frame: Frame) {
	let resume: Resume | undefined;
	frame.flush(() => {
		if (root && event.composedPath().includes(root)) resume = targets.get(instance)?.();
	});
	return resume;
}

export function useHeldTarget(instance: object, root: ReactElement | null) {
	const [held, setHeld] = useState<Promise<void>>();
	useLayoutEffect(() => {
		if (!root) return;
		targets.set(instance, () => {
			let complete!: () => void;
			const done = new Promise<void>((resolve) => {
				complete = resolve;
			});
			setHeld(done);
			return () => {
				setHeld(undefined);
				complete();
			};
		});
		return () => {
			targets.delete(instance);
		};
	}, [instance, root]);
	return held;
}

// React 19 clears currentTarget when a synthetic handler returns. After
// an immediate native stop this is the last place to flush that handler's
// actual changes. An observer that only reads the crop changes nothing.
function observeContinuation(event: ReactPointerEvent) {
	const field = Object.getOwnPropertyDescriptor(event, "currentTarget");
	if (!field?.configurable || !field.writable || event.isPropagationStopped()) return;
	let target = event.currentTarget;
	let following = false;
	function setTarget(next: typeof target) {
		target = next;
		if (next) following = true;
		else if (following && event.nativeEvent.eventPhase) flushSync(() => {});
	}
	function restore() {
		if (Object.getOwnPropertyDescriptor(event, "currentTarget")?.set === setTarget)
			Object.defineProperty(event, "currentTarget", { ...field, value: target });
	}
	Object.defineProperty(event, "currentTarget", {
		get: () => target,
		set: setTarget,
		configurable: true,
		enumerable: field.enumerable,
	});
	queueMicrotask(restore);
	return restore;
}

const observers = new WeakMap<PointerEvent, (event: ReactPointerEvent) => void>();

// Native propagation can stop while React still has handlers to call.
// Record the root's edit here, but leave the commit to the end of dispatch.
function withRelease(handler?: PointerEventHandler<HTMLElement>): PointerEventHandler<HTMLElement> {
	return (event) => {
		try {
			handler?.(event);
		} finally {
			const native = event.nativeEvent;
			if (native.cancelBubble) observers.get(native)?.(event);
		}
	};
}

export function releaseHandlers<
	T extends {
		onPointerUp?: PointerEventHandler<HTMLElement>;
		onPointerUpCapture?: PointerEventHandler<HTMLElement>;
	},
>(props: T) {
	const { onPointerUp, onPointerUpCapture, ...rest } = props;
	return {
		...rest,
		...(onPointerUp && { onPointerUp: withRelease(onPointerUp) }),
		...(onPointerUpCapture && { onPointerUpCapture: withRelease(onPointerUpCapture) }),
	};
}

// A stopped release can be followed by a compatibility mouse event, a
// focus change or another independent input before React renders. Use the
// document's event handlers plus events without an on* property.
function followingEvents(doc: EventTarget) {
	const events = new Set([
		"focusin",
		"focusout",
		"compositionstart",
		"compositionupdate",
		"compositionend",
		"textInput",
	]);
	for (const name in doc) {
		if (name.startsWith("on")) events.add(name.slice(2));
	}
	return events;
}

// React delegates events to its container. A consumer can stop propagation
// there from any part or ancestor. Observe the end of this release after the
// already registered handlers, including capture stops, without altering them.
export function observeRelease(event: PointerEvent, finish: () => void, beforeInput: () => void) {
	const path = event.composedPath();
	const boundary = event.currentTarget;
	if (!boundary) return;
	const doc = (event.target as Node | null)?.ownerDocument ?? boundary;
	let hasSnapshot = false;
	let restore: (() => void) | undefined;
	const snapshot = (synthetic: ReactPointerEvent) => {
		if (hasSnapshot) return;
		flushSync(() => {});
		hasSnapshot = true;
		restore = observeContinuation(synthetic);
	};
	observers.set(event, snapshot);
	// An immediate stop can skip the trailing listener. Don't let a second
	// input join that pending render and replace the earlier selection.
	const inputs = followingEvents(doc);
	// The instance already handles mouseup during window capture.
	inputs.delete("mouseup");

	const handleInput = () => {
		if (!event.eventPhase) beforeInput();
	};
	for (const type of inputs) boundary.addEventListener(type, handleInput, { capture: true, passive: true });
	const detach = () => {
		restore?.();
		observers.delete(event);
		for (const node of path) {
			node.removeEventListener("pointerup", afterHandlers, true);
			node.removeEventListener("pointerup", afterHandlers);
		}
	};
	function afterHandlers(next: Event) {
		if (
			next !== event ||
			(!event.cancelBubble && (event.currentTarget !== doc || event.eventPhase === event.CAPTURING_PHASE))
		)
			return;
		detach();
		finish();
	}
	for (const node of path) {
		if (node !== boundary) node.addEventListener("pointerup", afterHandlers, true);
		node.addEventListener("pointerup", afterHandlers);
	}
	return {
		// React may still be batching the commit after document bubbling.
		// Keep the next-input boundary until the pending release is consumed.
		detach() {
			detach();
			for (const type of inputs) boundary.removeEventListener(type, handleInput, true);
		},
		get isPending() {
			return observers.get(event) === snapshot;
		},
		get needsSnapshot() {
			return this.isPending && !hasSnapshot;
		},
	};
}
