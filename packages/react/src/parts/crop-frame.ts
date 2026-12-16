import {
	cloneElement,
	isValidElement,
	type PointerEventHandler,
	type ReactElement,
	type ReactNode,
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

type PartRender = (...args: unknown[]) => ReactNode;
type ReleaseProps = {
	children?: ReactNode;
	render?: ReactNode | PartRender;
	onPointerUp?: PointerEventHandler;
	onPointerUpCapture?: PointerEventHandler;
};

// Match keyed siblings by identity even if a parent moves them during capture.
// The actual order stays fixed until the release has finished propagating.
function releaseChildren(held: ReactNode[], current: ReactNode[]) {
	const keyed = new Map<string, ReactElement>();
	for (const child of current) if (isValidElement(child) && child.key !== null) keyed.set(child.key, child);
	const next = held.map((child, index) => {
		const match = isValidElement(child) && child.key !== null ? keyed.get(child.key) : undefined;
		return releaseTree(child, match ?? current[index]);
	});
	return next.every((child, index) => child === held[index]) ? held : next;
}

// Keep the target and its ancestors mounted, but let React dispatch to the
// current handlers on matching parts, including a part's custom render element.
function releaseTree(held: ReactNode, current: ReactNode): ReactNode {
	if (held === current) return held;
	if (Array.isArray(held)) return releaseChildren(held, Array.isArray(current) ? current : [current]);
	if (Array.isArray(current)) return releaseChildren([held], current)[0];
	if (!isValidElement<ReleaseProps>(held) || !isValidElement<ReleaseProps>(current)) return held;
	if (held.type !== current.type || held.key !== current.key) return held;
	const previous = held.props;
	const updated = current.props;
	const changes: ReleaseProps = {};
	for (const key of ["onPointerUp", "onPointerUpCapture"] as const) {
		if (previous[key] !== updated[key]) changes[key] = updated[key];
	}
	for (const key of ["children", "render"] as const) {
		const before = previous[key];
		const after = updated[key];
		if (before === after) continue;
		if (key === "render" && typeof before === "function" && typeof after === "function") {
			// SDK render props receive the same part props and state. Preserve
			// the pressed element even when the new render changes its tag.
			changes.render = (...args) => releaseTree(before(...args), after(...args));
			continue;
		}
		if (typeof before === "function" || typeof after === "function") continue;
		const child = releaseTree(before, after);
		if (child !== before) changes[key] = child;
	}
	return Object.keys(changes).length ? cloneElement(held, changes) : held;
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
	return held ? releaseTree(held, root) : root;
}

// React 19 checks the synthetic propagation flag before moving to the
// next component. An immediate native stop hides that handoff from DOM
// listeners. Observe only the next check on this event, keep its result,
// and restore the original method before the next user callback.
function onContinuation(event: ReactPointerEvent, continued: () => void) {
	const original = event.isPropagationStopped;
	if (original.call(event) || !Object.getOwnPropertyDescriptor(event, "isPropagationStopped")?.writable) return;
	function restore() {
		if (event.isPropagationStopped === check) event.isPropagationStopped = original;
	}
	function check() {
		restore();
		const stopped = original.call(event);
		if (!stopped && event.nativeEvent.eventPhase) continued();
		return stopped;
	}
	event.isPropagationStopped = check;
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

export function releaseHandlers(props: Pick<ReleaseProps, "onPointerUp" | "onPointerUpCapture">) {
	return { onPointerUp: withRelease(props.onPointerUp), onPointerUpCapture: withRelease(props.onPointerUpCapture) };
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
	const doc = event.currentTarget;
	if (!doc) return;
	let hasSnapshot = false;
	let restore: (() => void) | undefined;
	const snapshot = (synthetic: ReactPointerEvent) => {
		flushSync(() => {});
		hasSnapshot = true;
		restore = onContinuation(synthetic, () => {
			hasSnapshot = false;
		});
	};
	observers.set(event, snapshot);
	// An immediate stop can skip the trailing listener. Don't let a second
	// input join that pending render and replace the earlier selection.
	const inputs = followingEvents(doc);
	const handleInput = () => {
		if (!event.eventPhase) beforeInput();
	};
	for (const type of inputs) doc.addEventListener(type, handleInput, { capture: true, passive: true });
	const detach = () => {
		restore?.();
		observers.delete(event);
		for (const type of inputs) doc.removeEventListener(type, handleInput, true);
		for (const node of path) {
			node.removeEventListener("pointerup", afterHandlers, true);
			node.removeEventListener("pointerup", afterHandlers);
		}
	};
	function afterHandlers(next: Event) {
		if (next !== event || (!event.cancelBubble && event.currentTarget !== doc)) return;
		detach();
		finish();
	}
	for (const node of path) {
		if (node !== doc) node.addEventListener("pointerup", afterHandlers, true);
		node.addEventListener("pointerup", afterHandlers);
	}
	return {
		detach,
		get isPending() {
			return observers.get(event) === snapshot;
		},
		get needsSnapshot() {
			return this.isPending && !hasSnapshot;
		},
	};
}
