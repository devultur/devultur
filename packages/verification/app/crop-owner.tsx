import { type PointerEventHandler, useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { ImageCropperConfirm, ImageCropperImage, ImageCropperViewport } from "@devultur/react/image-cropper";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
import { photo } from "./cropper";

type Owner =
	| "cropImmediateCapture"
	| "cropImmediateBubble"
	| "cropImmediateDocument"
	| "cropRetiredHandler"
	| "cropKeyedHandler"
	| "cropAncestorEdit"
	| "cropViewportEdit"
	| "cropHandleEdit"
	| "cropCaptureSwap"
	| "cropCaptureRemove";

export function CropOwner({ fixture }: { fixture: Owner }) {
	const [source] = useState(() => {
		const canvas = photo(1000, 600);
		const context = canvas.getContext("2d")!;
		// The first exported row should be this one, even if the output size is unchanged.
		context.fillStyle = "#0f0";
		context.fillRect(0, 44, 210, 1);
		return canvas.toDataURL();
	});
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
	window.cropper = controller;
	window.cropEvents = events;
	window.cropFiles = files;
	const stopImmediately = useCallback(
		(event: PointerEvent) => {
			if (!(event.target as Element).closest?.('[data-slot="image-cropper-handle"]')) return;
			event.stopImmediatePropagation();
			const y = event.clientX === 501 ? 41 : 44;
			events.push("immediate");
			setCrop({ x: 100, y, width: 800, height: 540 - y });
		},
		[events],
	);
	useEffect(() => {
		if (fixture !== "cropImmediateDocument") return;
		document.addEventListener("pointerup", stopImmediately);
		return () => document.removeEventListener("pointerup", stopImmediately);
	}, [fixture, stopImmediately]);
	const interrupt: PointerEventHandler<HTMLElement> = (event) => stopImmediately(event.nativeEvent);
	const retired = fixture === "cropRetiredHandler";
	const keyed = fixture === "cropKeyedHandler";
	const capture = keyed || retired || fixture === "cropCaptureSwap" || fixture === "cropCaptureRemove";
	const swapped = crop.y === 44;
	const handleRelease: PointerEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		events.push(capture ? "capture" : "up");
		if (event.clientX === 501) event.stopPropagation();
		const update = () => setCrop({ x: 100, y: 44, width: 800, height: 496 });
		// A capture handler can render immediately, before the bubble listeners run.
		if (capture) flushSync(update);
		else update();
	};
	const stale: PointerEventHandler<HTMLElement> = (event) => {
		if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
		events.push("stale");
		setCrop({ ...crop, y: crop.y - 1, height: crop.height + 1 });
	};
	const bubble = () => events.push("bubble");
	const edge = (
		<ImageCropperHandle
			key="edge"
			position="n"
			render={keyed ? <div onPointerUp={swapped ? bubble : stale} /> : undefined}
			onPointerUp={fixture === "cropHandleEdit" ? handleRelease : undefined}
		/>
	);
	const decoration = <span key="decoration" />;
	function handleLayout() {
		if (!keyed) return (fixture !== "cropCaptureRemove" || !swapped) && edge;
		if (swapped) return [decoration, edge];
		return crop.y === 39 ? edge : [edge, decoration];
	}
	const rootRelease = retired ? (swapped ? undefined : stale) : capture && !keyed ? bubble : undefined;
	return (
		<div onPointerUp={fixture === "cropAncestorEdit" ? handleRelease : undefined}>
			<ImageCropper
				src={source}
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				outputFormat="png"
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}:${next.height}`)}
				render={fixture === "cropCaptureSwap" && swapped ? <section /> : <div />}
				onPointerUpCapture={fixture === "cropImmediateCapture" ? interrupt : capture ? handleRelease : undefined}
				onPointerUp={fixture === "cropImmediateBubble" ? interrupt : rootRelease}
				onCrop={(file) => {
					files.push(file);
				}}
			>
				<ImageCropperViewport onPointerUp={fixture === "cropViewportEdit" ? handleRelease : undefined}>
					<ImageCropperImage alt="Test photo" />
					{handleLayout()}
				</ImageCropperViewport>
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</div>
	);
}
