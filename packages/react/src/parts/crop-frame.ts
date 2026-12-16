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
	const localDocument = withValue(doc, "defaultView", clock);
	return {
		element: withValue(element, "ownerDocument", localDocument),
		flush() {
			const callback = pending;
			if (!callback) return;
			pending = undefined;
			view.cancelAnimationFrame(id);
			flushSync(() => callback(view.performance.now()));
		},
	};
}
