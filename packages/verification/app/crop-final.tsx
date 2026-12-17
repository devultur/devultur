import { useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import {
	ImageCropperConfirm,
	ImageCropperFlip,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperRotate,
	ImageCropperSelection,
	ImageCropperViewport,
	ImageCropperZoom,
} from "@devultur/react/image-cropper";
import type { FinalFixture } from "../crop-final-fixtures";
import { markedPhoto } from "./crop-resolved";

export function FinalGesture({ fixture }: { fixture: FinalFixture }) {
	const [src] = useState(markedPhoto);
	const [controller] = useState(createImageCropperController);
	const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const frame = fixture.includes("Frame");
	const contacts = fixture === "cropFinalFrameContacts";
	window.cropper = controller;
	window.cropEvents = events;
	window.cropFiles = files;
	window.editAfterRelease = (sync) => {
		const edit = () => setCrop({ x: 100, y: 44, width: 800, height: frame ? 480 : 496 });
		if (sync) flushSync(edit);
		else edit();
	};
	return (
		<ImageCropper
			src={src}
			controller={controller}
			crop={crop}
			mode={frame ? "frame" : "box"}
			outputFormat="png"
			onCrop={(file) => {
				files.push(file);
			}}
			onCropChange={(next, details) => {
				if (details.reason === "step-key" && (fixture.endsWith("Cancelled") || fixture.endsWith("Back")))
					return details.cancel();
				if (details.reason === "imperative" && fixture.endsWith("Rejected")) return details.cancel();
				if (details.reason !== "drag") return setCrop(next);
				if (fixture.endsWith("Origin")) return;
				if (fixture.endsWith("Repeat") || fixture.endsWith("Return")) {
					const y = next.y === 60 ? 64 : 30;
					return setCrop((previous) => (previous.y === y ? previous : { ...next, y, height: 540 - y }));
				}
				setCrop(next);
			}}
			onMouseUp={(event) => {
				if (!fixture.endsWith("Mouse") || !(event.target as Element).closest('[data-slot="image-cropper-viewport"]'))
					return;
				events.push("edit");
				window.editAfterRelease(false);
			}}
			onPointerUp={
				contacts
					? (event) => {
							if (event.pointerType === "touch" && event.pointerId === 2) events.push("bubble:2");
						}
					: undefined
			}
			onPointerUpCapture={(event) => {
				if (contacts && event.pointerType === "touch" && event.pointerId === 2 && event.altKey) {
					events.push("stop:2");
					event.stopPropagation();
				}
				if (fixture.endsWith("Immediate")) event.nativeEvent.stopImmediatePropagation();
				if (fixture.endsWith("Stop")) event.stopPropagation();
			}}
			onCropCommit={(next, details) => {
				if (contacts && details.reason === "drag") events.push(`pointer:${details.event?.pointerId}`);
				events.push(`${details.reason}:${next.y}:${next.height}`);
			}}
		>
			<ImageCropperViewport>
				<ImageCropperImage alt="Test photo" />
				<ImageCropperSelection aria-label="Selection">
					{!frame && (
						<ImageCropperHandle
							position="n"
							aria-label="Top edge"
							onPointerUp={
								fixture === "cropFinalBoxEdit" || fixture === "cropFinalBoxMouse"
									? (event) => event.nativeEvent.stopImmediatePropagation()
									: undefined
							}
						/>
					)}
				</ImageCropperSelection>
			</ImageCropperViewport>
			<ImageCropperRotate>Rotate</ImageCropperRotate>
			<ImageCropperFlip>Flip</ImageCropperFlip>
			<ImageCropperZoom aria-label="Zoom" />
			<ImageCropperConfirm>Confirm</ImageCropperConfirm>
		</ImageCropper>
	);
}
