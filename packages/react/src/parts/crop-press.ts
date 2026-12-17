import { sourceOf } from "@ui-sdk/core";
import type { imageCropper } from "@ui-sdk/core/image-cropper";
import { cropFrame } from "./crop-frame";
import { sameCrop } from "./crop-geometry";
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
			const { selectionPointerdown, viewportPointerdown, keydown } = internal;
			internal.keydown = (event, edge) => {
				const { dragging, crop, src } = instance.get();
				const handled = event.defaultPrevented;
				keydown(event, edge);
				// beta.25 also consumes the pending drag when a key is cancelled or clamped.
				if (!dragging || !crop || handled || !event.defaultPrevented || afterKey.current) return;
				afterKey.current = {
					controlled: isControlled.current,
					finish(up, commit, selection) {
						const current = instance.get();
						const released = selection === undefined ? current.crop : selection;
						if (current.src === src && released && !sameCrop(crop, released))
							commit(released, { reason: "drag", event: up, source: sourceOf(up) });
					},
				};
			};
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
				if (instance.get().mode === "frame") capture(event);
				viewportPointerdown(event, element);
			};
		},
	};
}
