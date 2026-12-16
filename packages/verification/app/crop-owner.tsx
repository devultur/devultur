import { type PointerEventHandler, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { ImageCropperConfirm, ImageCropperImage, ImageCropperViewport } from "@devultur/react/image-cropper";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
import { photo } from "./cropper";

type Owner = "cropAncestorEdit" | "cropViewportEdit" | "cropHandleEdit" | "cropCaptureSwap" | "cropCaptureRemove";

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
	const capture = fixture === "cropCaptureSwap" || fixture === "cropCaptureRemove";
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
				onPointerUpCapture={capture ? handleRelease : undefined}
				onPointerUp={capture ? () => events.push("bubble") : undefined}
				onCrop={(file) => {
					files.push(file);
				}}
			>
				<ImageCropperViewport onPointerUp={fixture === "cropViewportEdit" ? handleRelease : undefined}>
					<ImageCropperImage alt="Test photo" />
					{(fixture !== "cropCaptureRemove" || !swapped) && (
						<ImageCropperHandle position="n" onPointerUp={fixture === "cropHandleEdit" ? handleRelease : undefined} />
					)}
				</ImageCropperViewport>
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</div>
	);
}
