import { type PointerEventHandler, type ReactElement, useLayoutEffect, useState } from "react";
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
		flush(retain: () => void) {
			const callback = pending;
			pending = undefined;
			if (callback) view.cancelAnimationFrame(id);
			// A key may share this batch with pointerup even without another move.
			flushSync(() => {
				if (callback) {
					retain();
					callback(view.performance.now());
				}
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

export function useReleaseTarget(instance: object, root: ReactElement | null) {
	const [held, setHeld] = useState<ReactElement>();
	useLayoutEffect(() => {
		if (!root) return;
		targets.set(instance, () => {
			setHeld(root);
			return () => setHeld(undefined);
		});
		return () => {
			targets.delete(instance);
		};
	}, [instance, root]);
	return held ?? root;
}

type ReleaseProps = {
	onPointerUp?: PointerEventHandler<HTMLElement>;
	onPointerUpCapture?: PointerEventHandler<HTMLElement>;
};
export function releaseHandlers(props: ReleaseProps, finish: (event: PointerEvent) => void): ReleaseProps {
	const wrap =
		(handler?: PointerEventHandler<HTMLElement>): PointerEventHandler<HTMLElement> =>
		(event) => {
			try {
				handler?.(event);
			} finally {
				if (handler || event.nativeEvent.cancelBubble) finish(event.nativeEvent);
			}
		};
	return { onPointerUp: wrap(props.onPointerUp), onPointerUpCapture: wrap(props.onPointerUpCapture) };
}
