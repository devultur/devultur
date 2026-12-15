import { type PointerEventHandler, useCallback, useContext, useSyncExternalStore } from "react";
import {
	ImageCropperHandle as Handle,
	ImageCropperSelection as Selection,
	ImageCropperViewport as Viewport,
} from "@ui-sdk/react/image-cropper";
import { mergeProps } from "@ui-sdk/react/primitive";
import { CropperContext, handleMinimum } from "./crop-bounds";

const subscribeToNothing = () => () => {};

// UI SDK runs the part's onPointerDown immediately before starting the drag.
// Snapshot the crop after the application has made any synchronous edits.
function usePress(
	mode: "box" | "frame",
	onPointerDown?: PointerEventHandler<HTMLDivElement>,
): PointerEventHandler<HTMLDivElement> {
	const scope = useContext(CropperContext);
	return (event) => {
		onPointerDown?.(event);
		if (!event.defaultPrevented && scope?.instance.get().mode === mode) scope.captureStart(event.nativeEvent);
	};
}

export const ImageCropperSelection: typeof Selection = ({ onPointerDown, ...props }) => (
	<Selection {...props} onPointerDown={usePress("box", onPointerDown)} />
);

export const ImageCropperViewport: typeof Viewport = ({ onPointerDown, ...props }) => (
	<Viewport {...props} onPointerDown={usePress("frame", onPointerDown)} />
);

export const ImageCropperHandle: typeof Handle = ({ ref, onPointerDown, ...props }) => {
	const instance = useContext(CropperContext)?.instance ?? null;
	const press = usePress("box", onPointerDown);
	const vertical = props.position === "n" || props.position === "s";
	const minimum = useSyncExternalStore(
		instance?.subscribe ?? subscribeToNothing,
		() => handleMinimum(instance, vertical),
		() => undefined,
	);
	const override = props["aria-valuemin"];
	const bind = useCallback(
		(element: HTMLDivElement | null) => {
			if (!instance || !element) return;
			// UI SDK writes its live attributes after store subscribers run. A move
			// can overwrite the minimum without changing the value React rendered.
			let bound = true;
			let scheduled = false;
			const sync = () => {
				if (scheduled) return;
				scheduled = true;
				queueMicrotask(() => {
					scheduled = false;
					if (!bound) return;
					const value = override ?? handleMinimum(instance, vertical);
					if (value !== undefined && element.getAttribute("aria-valuemin") !== String(value))
						element.setAttribute("aria-valuemin", String(value));
				});
			};
			sync();
			const unsubscribe = instance.subscribe(sync);
			return () => {
				bound = false;
				unsubscribe();
			};
		},
		[instance, vertical, override],
	);
	return (
		<Handle aria-valuemin={minimum} {...props} onPointerDown={press} ref={mergeProps({ ref }, { ref: bind }).ref} />
	);
};
