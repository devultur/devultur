import { type PointerEventHandler, type PointerEvent as ReactPointerEvent, useLayoutEffect } from "react";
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

export function cropFrame(element: HTMLElement, interrupted: () => boolean) {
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
	return {
		element: withValue(element, "ownerDocument", localDocument),
		finish(event: PointerEvent) {
			onUp?.call(doc, event);
		},
		flush() {
			const callback = pending;
			if (!callback) return;
			pending = undefined;
			view.cancelAnimationFrame(id);
			flushSync(() => callback(view.performance.now()));
		},
	};
}

type Frame = NonNullable<ReturnType<typeof cropFrame>>;
type ReleaseProps = {
	onPointerUp?: PointerEventHandler<HTMLElement>;
	onPointerUpCapture?: PointerEventHandler<HTMLElement>;
};
const handlers = new WeakSet<object>();
const releases = new WeakMap<PointerEvent, { instance: object; frame: Frame }>();

export function releaseFrame(instance: object, root: Element | null | undefined, event: PointerEvent, frame: Frame) {
	if (handlers.has(instance) && root && event.composedPath().includes(root)) {
		releases.set(event, { instance, frame });
		return;
	}
	frame.flush();
}

// Keep the target mounted until React collects the bubble callbacks. A
// capture handler can instead stop the event here and close the editor.
function captureRelease(
	event: ReactPointerEvent<HTMLElement>,
	handler: PointerEventHandler<HTMLElement>,
	frame: Frame,
) {
	const native = event.nativeEvent;
	const stop = event.stopPropagation;
	event.stopPropagation = () => {
		frame.flush();
		stop.call(event);
	};
	try {
		handler(event);
	} finally {
		event.stopPropagation = stop;
		if (native.cancelBubble) {
			releases.delete(native);
			frame.finish(native);
		}
	}
}

export function useReleaseProps(instance: object, props: ReleaseProps): ReleaseProps {
	const hasHandler = !!(props.onPointerUp || props.onPointerUpCapture);
	useLayoutEffect(() => {
		if (!hasHandler) return;
		handlers.add(instance);
		return () => {
			handlers.delete(instance);
		};
	}, [instance, hasHandler]);
	function wrap(handler: PointerEventHandler<HTMLElement>, capture = false): PointerEventHandler<HTMLElement> {
		return (event) => {
			const native = event.nativeEvent;
			const release = releases.get(native);
			if (!release || release.instance !== instance) return handler(event);
			if (capture && props.onPointerUp) return captureRelease(event, handler, release.frame);
			releases.delete(native);
			// React has now collected its callbacks even if flushing the frame
			// removes the pressed handle or replaces the root.
			release.frame.flush();
			try {
				handler(event);
			} finally {
				if (native.cancelBubble) release.frame.finish(native);
			}
		};
	}
	return {
		...(props.onPointerUp ? { onPointerUp: wrap(props.onPointerUp) } : {}),
		...(props.onPointerUpCapture ? { onPointerUpCapture: wrap(props.onPointerUpCapture, true) } : {}),
	};
}
