import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { sourceOf } from "@ui-sdk/core";
import type {
	ImageCropperCropChangeDetails,
	ImageCropperCropCommitDetails,
	ImageCropperOptions,
	imageCropper,
} from "@ui-sdk/core/image-cropper";
import { type Crop, sameCrop } from "./crop-geometry";
import type { PointerStart } from "./crop-gesture";

export type CommandPhoto = { src: string | undefined };
export function useCommandPhoto(src: CommandPhoto["src"]) {
	// A URL can become active again after the owner switched photos.
	const photo = useMemo(() => ({ src }), [src]);

	const currentPhoto = useRef(photo);
	useLayoutEffect(() => {
		currentPhoto.current = photo;
	}, [photo]);
	return { photo, currentPhoto };
}
type Reason = ImageCropperCropCommitDetails["reason"];
export type ProposedEdit = {
	previous: Crop | null;
	next: Crop;
	origin: Crop | null;
	reason: Reason;
	photo: CommandPhoto;
	event?: Event;
	pendingZoom?: ProposedEdit;
};
// The slider and wheel coalesce several changes. Keep their first accepted
// rectangle so a return to it will not trigger a redundant save.
export function proposedEdit(
	prior: ProposedEdit | null,
	previous: Crop | null,
	next: Crop,
	details: ImageCropperCropChangeDetails,
	{ photo, controller }: { photo: CommandPhoto; controller: boolean },
): ProposedEdit {
	const { reason, event } = details;
	const series = !controller && (reason === "wheel" || reason === "zoom-input");
	const origin = series && prior?.reason === reason && prior.photo === photo ? prior.origin : previous;
	const pendingZoom =
		prior?.photo === photo && !series
			? (prior.pendingZoom ?? (prior.reason === "wheel" || prior.reason === "zoom-input" ? prior : undefined))
			: undefined;
	return { next, previous, origin, reason, photo, event, pendingZoom };
}

// Keyboard and button actions run in an event. A controller command
// can also originate in an effect, where React cannot flush synchronously.
export function isCommand(reason: Reason) {
	return (
		reason === "step-key" ||
		reason === "zoom-key" ||
		reason === "rotate-key" ||
		reason === "rotate-press" ||
		reason === "flip-press" ||
		reason === "imperative"
	);
}
type Instance = ReturnType<typeof imageCropper>;
type Commit = NonNullable<ImageCropperOptions["onCropCommit"]>;
// Events originating in a shadow tree can be absent from window.event.
// Observe the owning tree in capture so a sibling can issue commands too.
const commandInputs = [
	"click",
	"dblclick",
	"contextmenu",
	"keydown",
	"keyup",
	"keypress",
	"beforeinput",
	"input",
	"change",
	"submit",
	"pointerdown",
	"pointermove",
	"pointerup",
	"pointercancel",
	"pointerover",
	"pointerout",
	"mousedown",
	"mousemove",
	"mouseup",
	"touchstart",
	"touchmove",
	"touchend",
	"wheel",
	"scroll",
	"focusin",
	"focusout",
	"focus",
	"blur",
	"drag",
	"dragover",
	"drop",
];
function useCommandEvent(instance: Instance) {
	const shadowEvent = useRef<WeakRef<Event> | undefined>(undefined);
	useLayoutEffect(() => {
		const root = instance.part("root").el?.getRootNode();
		if (root?.nodeType !== 11 || !("host" in root)) return;
		const capture = (event: Event) => {
			// A native event may run microtasks between capture and the owner.
			// Read the active dispatch without keeping its target alive afterwards.
			shadowEvent.current = new WeakRef(event);
		};
		for (const type of commandInputs) root.addEventListener(type, capture, true);
		return () => {
			for (const type of commandInputs) root.removeEventListener(type, capture, true);
		};
	}, [instance]);
	return useCallback(() => {
		const captured = shadowEvent.current?.deref();
		return captured?.eventPhase ? captured : instance.part("root").el?.ownerDocument.defaultView?.event;
	}, [instance]);
}

// beta.25 omits commit when the raw final proposal equals the press.
// End the series even then, using the actual controlled selection.
export function useCommandTracking(
	instance: Instance,
	proposal: RefObject<ProposedEdit | null>,
	commit: Commit,
	pointer: RefObject<Map<string, PointerStart>>,
	rejectedSource?: string,
) {
	// A source that was declined must be proposed again if the user
	// returns before its replacement finishes loading.
	useLayoutEffect(() => {
		const { src, cropFor, natural } = instance.get();
		if (!natural && cropFor !== undefined && cropFor === rejectedSource && src !== cropFor)
			instance.part("root").store.set({ cropFor: undefined });
	});
	const latest = useRef(commit);
	const commandEvent = useCommandEvent(instance);
	const issuing = useRef(false);
	const ownerEvent = useRef<Event | undefined>(undefined);
	// React can run effects before the native handler returns. In that case
	// let the owner render the correction through the regular layout effect.
	useLayoutEffect(() => {
		if (!issuing.current) ownerEvent.current = commandEvent();
	});
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useLayoutEffect(() => {
		latest.current = commit;
	}, [commit]);
	const feature = useMemo<Parameters<Instance["use"]>[0]>(() => {
		function finish(reason: "wheel" | "zoom-input", event: Event) {
			const pending = proposal.current;
			if (!pending || pending.reason !== reason) return;
			proposal.current = null;
			const { crop, src } = instance.get();
			if (!crop || pending.photo.src !== src || sameCrop(crop, pending.origin)) return;
			if (reason === "wheel") latest.current(crop, { reason, event: event as WheelEvent, source: sourceOf(event) });
			else latest.current(crop, { reason, event, source: sourceOf(event) });
		}
		return {
			slots: {},
			extend(api) {
				// Public commands may carry any event and reason. Track their synchronous
				// scope, including nested commands, rather than classifying by the label.
				function track<Args extends unknown[]>(write: (...args: Args) => boolean) {
					return (...args: Args) => {
						const event = commandEvent();
						const previous = issuing.current;
						issuing.current = true;
						try {
							if (!previous && event?.eventPhase && ownerEvent.current !== event)
								return flushSync(() => write(...args));
							return write(...args);
						} finally {
							issuing.current = previous;
						}
					};
				}
				api.setCrop = track(api.setCrop);
				api.setZoom = track(api.setZoom);
				api.rotate = track(api.rotate);
				api.flip = track(api.flip);
				const { internal } = api;
				const { zoomInput, zoomCommit, wheel, viewportPointerdown, selectionPointerdown } = internal;
				function beforePress(event: PointerEvent) {
					if (instance.get().dragging || event.defaultPrevented || event.button !== 0) return;
					const pending = proposal.current;
					if (pending?.reason === "wheel" || pending?.reason === "zoom-input")
						finish(pending.reason, pending.event ?? event);
				}
				internal.viewportPointerdown = (event, element) => {
					if (instance.get().mode === "frame") beforePress(event);
					viewportPointerdown(event, element);
				};
				internal.selectionPointerdown = (event, element, edge) => {
					if (instance.get().mode === "box") beforePress(event);
					selectionPointerdown(event, element, edge);
				};
				internal.zoomInput = (event, element) => {
					const pending = proposal.current;
					if (pending?.reason === "wheel") finish("wheel", pending.event ?? event);
					zoomInput(event, element);
				};
				internal.zoomCommit = (event) => {
					zoomCommit(event);
					finish("zoom-input", event);
				};
				internal.wheel = (event, element) => {
					const pending = proposal.current;
					if (pending?.reason === "zoom-input") finish("zoom-input", pending.event ?? event);
					wheel(event, element);
					clearTimeout(timer.current);
					// The SDK ends its wheel series after 300 ms of inactivity. Its timer
					// is registered first and consumes the proposal if it emits a commit.
					timer.current = setTimeout(() => finish("wheel", event), 300);
				};
			},
		};
	}, [instance, proposal, commandEvent]);
	useLayoutEffect(() => {
		instance.use(feature);
		// beta.25 has one shared commit slot for pointer and zoom. A source
		// transition invalidates the old series even if its URL later returns.
		let previous = instance.get();
		const unsubscribe = instance.subscribe(() => {
			const current = instance.get();
			// A stationary contact never took ownership of a zoom.
			const contact = Array.from(pointer.current.values()).at(-1);
			const ended = previous.dragging && !current.dragging && contact?.moved;
			if (previous.src !== current.src || ended) {
				clearTimeout(timer.current);
				const reason = proposal.current?.reason;
				if (reason === "wheel" || reason === "zoom-input") proposal.current = null;
			}
			previous = current;
		});
		return () => {
			unsubscribe();
			clearTimeout(timer.current);
		};
	}, [instance, feature, proposal, pointer]);
	return issuing;
}

// Effects cannot use flushSync. Reconcile their controller command with
// the next committed owner render and reject stale or unchanged proposals.
export function useControllerCompletion(
	instance: Instance,
	proposal: RefObject<ProposedEdit | null>,
	commit: Commit,
	photo: CommandPhoto,
) {
	const [pending, setPending] = useState<{ edit: ProposedEdit; details: ImageCropperCropCommitDetails }>();
	useLayoutEffect(() => {
		if (!pending) return;
		setPending(undefined);
		const { edit, details } = pending;
		const { src, crop } = instance.get();
		if (proposal.current !== edit) return;
		proposal.current =
			edit.photo === photo && crop && sameCrop(crop, edit.previous) ? (edit.pendingZoom ?? null) : null;
		if (edit.photo !== photo || src !== photo.src || !crop || sameCrop(crop, edit.previous)) return;
		commit(crop, details);
	}, [pending, instance, proposal, commit, photo]);
	return setPending;
}

export function proposeCrop(
	onCropChange: ImageCropperOptions["onCropChange"],
	crop: Crop,
	details: Extract<ImageCropperCropCommitDetails, { reason: "image-load" | "drag" }>,
) {
	let cancelled = false;
	onCropChange?.(
		{ ...crop },
		{
			...details,
			cancel: () => {
				cancelled = true;
			},
			get canceled() {
				return cancelled;
			},
		},
	);
	return !cancelled;
}
