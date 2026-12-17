import type { ImageCropperCropChangeDetails, imageCropper } from "@ui-sdk/core/image-cropper";
import { cropFrame } from "./crop-frame";
import type { PointerStart, useCropGesture } from "./crop-gesture";

type Instance = ReturnType<typeof imageCropper>;
// The SDK reads its origin as the part starts the gesture. The application’s part handler
// has already run, and a bubbling ancestor can still edit the selection later.
// Capture at that boundary for both direct SDK parts and Devultur parts.
export function pressFeature(
	instance: Instance,
	pointer: ReturnType<typeof useCropGesture>["pointer"],
	watch: { readonly current: ((doc: Document) => void) | null },
	afterKey: ReturnType<typeof useCropGesture>["afterKey"],
	isControlled: { readonly current: boolean },
): Parameters<Instance["use"]>[0] {
	function capture(event: PointerEvent, edge: PointerStart["edge"] = null) {
		const { pointerId, pointerType, isPrimary, clientX, clientY } = event;
		if (event.button !== 0 || event.defaultPrevented) return;
		if (!isPrimary && pointerType !== "mouse" && pointerType !== "") return;
		watch.current?.((event.target as Element).ownerDocument);
		// A frame pan starts on press, before the first move can identify its owner.
		pointer.current.delete(pointerType);
		pointer.current.set(pointerType, { pointerId, clientX, clientY, edge, crop: instance.get().crop });
	}
	return {
		slots: {},
		extend({ internal }) {
			const { selectionPointerdown, viewportPointerdown } = internal;
			internal.selectionPointerdown = (event, element, handle) => {
				// A nested handle's press also reaches the surrounding selection.
				const target = event.target as Element | null;
				const fromHandle = handle === "move" && target?.closest?.('[data-slot="image-cropper-handle"]');
				if (!fromHandle && instance.get().mode === "box") capture(event, handle);
				const start = pointer.current.get(event.pointerType);
				if (!start || start.pointerId !== event.pointerId || fromHandle)
					return selectionPointerdown(event, element, handle);
				const frame = cropFrame(element, () => !!afterKey.current?.controlled);
				start.frame = frame;
				selectionPointerdown(event, frame?.element ?? element, handle);
			};
			internal.viewportPointerdown = (event, element) => {
				const { mode, dragging } = instance.get();
				if (mode !== "frame") return viewportPointerdown(event, element);
				// Keep the first press as the origin but transfer release ownership
				// when the remaining contact continues the pan.
				if (dragging === "pan") {
					const active = Array.from(pointer.current.values()).at(-1);
					if (active?.contacts && (event.pointerType !== "mouse" || event.button === 0))
						active.contacts.set(event.pointerId, event.pointerType);
					return viewportPointerdown(event, element);
				}
				capture(event);
				const start = pointer.current.get(event.pointerType);
				if (!start || start.pointerId !== event.pointerId) return viewportPointerdown(event, element);
				start.contacts = new Map([[event.pointerId, event.pointerType]]);
				start.frame = cropFrame(element, () => isControlled.current, true);
				viewportPointerdown(event, start.frame?.element ?? element);
			};
		},
	};
}

// The SDK rolls a cancelled pan back to its pointer-down crop. An
// unmoved contact has no preview to undo, even after an independent zoom.
export function stationaryPan(starts: Map<string, PointerStart>) {
	const owner = Array.from(starts.values()).at(-1);
	return owner?.contacts && !owner.moved ? owner : undefined;
}
export function markPinch(starts: Map<string, PointerStart>) {
	for (const start of starts.values()) {
		if (!start.contacts) continue;
		start.scaled = true;
		start.moved = true;
	}
}
export function transferContact(
	event: PointerEvent,
	owner: PointerStart | undefined,
	starts: Map<string, PointerStart>,
) {
	const contacts = owner?.contacts;
	if (!owner || !contacts || contacts.get(event.pointerId) !== event.pointerType || contacts.size < 2) return false;
	contacts.delete(event.pointerId);
	if (owner.pointerId === event.pointerId && starts.get(event.pointerType) === owner) {
		const [id, type] = contacts.entries().next().value!;
		owner.pointerId = id;
		starts.set(type, owner);
	}
	owner.frame?.finish(event);
	return true;
}

// The SDK rounds before notifying us. An edge can shift by one pixel while
// the rounded size stays unchanged. Identify the interaction by its handle.
export function isHandleResize(details: ImageCropperCropChangeDetails, dragging: PointerStart["edge"]) {
	if (details.reason === "drag") return dragging !== null && dragging !== "move" && dragging !== "pan";
	if (details.reason !== "step-key") return false;
	const target = details.event?.target as Element | null;
	return !!target?.closest?.('[data-slot="image-cropper-handle"]');
}
