import { useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "@devultur/react";
import {
	ImageCropperConfirm,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
	ImageCropperZoom,
} from "@devultur/react/image-cropper";
import type { SeriesFixture } from "../crop-series-fixtures";
import { nextInput } from "../crop-series-fixtures";
import { markedPhoto } from "./crop-final-photo";
import { photo } from "./cropper";

declare global {
	interface Window {
		applyOwnerCrop: (action: "photo" | "edit" | "snap") => void;
	}
}
const initial = { x: 100, y: 60, width: 800, height: 480 };
const snapped = { x: 200, y: 120, width: 600, height: 360 };
export function earlierListeners(fixture: SeriesFixture) {
	const photo = fixture.endsWith("Photo") && !/Wheel|Slider/.test(fixture);
	const stop = fixture.endsWith("Stop");
	const follow = nextInput[fixture];
	if (!photo && !stop && !follow) return;
	document.addEventListener(
		"pointerup",
		(event) => {
			if (photo) window.applyOwnerCrop("photo");
			else event.stopImmediatePropagation();
		},
		{ capture: photo || stop, once: true },
	);
	if (follow)
		(follow === "mouseup" ? window : document).addEventListener(follow, () => window.applyOwnerCrop("edit"), {
			capture: true,
			once: true,
		});
}
export function Series({ fixture }: { fixture: SeriesFixture }) {
	const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
	const [src, setSrc] = useState(markedPhoto);
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const box = fixture.includes("Box");
	window.cropper = controller;
	window.cropFiles = files;
	window.cropEvents = events;
	window.applyOwnerCrop = (action) =>
		flushSync(() => {
			events.push(action);
			if (action === "photo") setSrc(photo(1000, 600).toDataURL());
			setCrop(action === "snap" ? snapped : { ...initial, y: 44 });
		});
	return (
		<ImageCropper
			src={src}
			mode={box ? "box" : "frame"}
			crop={crop}
			controller={controller}
			outputFormat="png"
			onCrop={(file) => {
				files.push(file);
			}}
			onCropChange={(next, details) => {
				if (fixture.endsWith("Adjust") && next.width === 800) return setCrop({ ...next, y: 44 });
				if ((fixture.endsWith("Translate") || fixture.endsWith("Key")) && details.reason !== "drag")
					return setCrop({ ...next, y: Math.floor(next.y / 16) * 16 });
				setCrop(next);
			}}
			onPointerUp={(event) => {
				if (fixture.endsWith("Translate") && (event.target as Element).closest('[data-slot="image-cropper-viewport"]'))
					controller.setCrop({ ...controller.getCrop()!, y: 43 });
			}}
			onCropCommit={(next, details) => {
				const id =
					details.reason === "pinch" && details.event && "pointerId" in details.event
						? `:${details.event.pointerId}`
						: "";
				events.push(`${details.reason}:${next.y}:${next.width}${id}`);
			}}
		>
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
				<ImageCropperSelection aria-label="Selection">
					{box && <ImageCropperHandle position="n" aria-label="Top edge" />}
				</ImageCropperSelection>
			</ImageCropperViewport>
			<ImageCropperZoom aria-label="Zoom" />
			<ImageCropperConfirm>Confirm</ImageCropperConfirm>
		</ImageCropper>
	);
}
