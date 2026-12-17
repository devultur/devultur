import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "@devultur/react";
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
import type { DecisionFixture } from "../crop-decision-fixtures";
import { markedPhoto } from "./crop-final-photo";
import { photo } from "./cropper";

const initial = { x: 100, y: 60, width: 800, height: 480 };
const zoomed = { x: 200, y: 120, width: 600, height: 360 };
export function Decision({ fixture }: { fixture: DecisionFixture }) {
	const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
	const [src, setSrc] = useState(markedPhoto);
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [steps] = useState<number[]>([]);
	const isBox = fixture.includes("Box");
	window.cropper = controller;
	window.cropFiles = files;
	window.cropEvents = events;
	window.editAfterRelease = (sync) => {
		const edit = () => setCrop({ ...initial, y: 44 });
		if (sync) flushSync(edit);
		else edit();
	};
	const stop = useCallback(
		(event: Event) => {
			if (!(event.target as Element).closest('[data-slot="image-cropper-viewport"]')) return;
			event.stopImmediatePropagation();
			flushSync(() => setCrop({ ...initial, y: 43 }));
			events.push(`seen:${controller.getCrop()?.y}`);
		},
		[events, controller],
	);
	useEffect(() => {
		if (fixture.includes("Native")) {
			const capture = fixture.endsWith("Window") ? window : document;
			const inside = (event: Event) => (event.target as Element).closest('[data-slot="image-cropper-viewport"]');
			function handleUp(event: Event) {
				if (!inside(event)) return;
				events.push("up");
				if (capture === window) event.stopImmediatePropagation();
			}
			function handleEdit(event: Event) {
				if (!inside(event)) return;
				events.push("edit");
				flushSync(() => setCrop({ ...initial, y: 44 }));
			}
			document.addEventListener("pointerup", handleUp);
			capture.addEventListener("mouseup", handleEdit, true);
			return () => {
				document.removeEventListener("pointerup", handleUp);
				capture.removeEventListener("mouseup", handleEdit, true);
			};
		}
		if (!fixture.endsWith("Document")) return;
		document.addEventListener("pointerup", stop);
		return () => document.removeEventListener("pointerup", stop);
	}, [fixture, stop, events]);
	return (
		<div
			onPointerUp={(event) => {
				if (!(event.target as Element).closest('[data-slot="image-cropper-viewport"]')) return;
				if (fixture.endsWith("Command")) return controller.setCrop({ ...initial, y: 44 });
				if (fixture.endsWith("Ancestor")) return stop(event.nativeEvent);
				if (!fixture.endsWith("Photo")) return;
				events.push("replace");
				setSrc(photo(1000, 600).toDataURL());
				setCrop({ ...initial, y: 44 });
			}}
		>
			<ImageCropper
				mode={isBox ? "box" : "frame"}
				controller={controller}
				src={src}
				crop={crop}
				outputFormat="png"
				onCrop={(file) => {
					files.push(file);
				}}
				onPointerUpCapture={fixture.endsWith("Stop") ? (event) => event.stopPropagation() : undefined}
				onCropChange={(next, details) => {
					if (details.reason === "flip-press" || details.reason === "rotate-press")
						return setCrop({ ...next, y: Math.floor(next.y / 16) * 16 });
					if (fixture.includes("Zoom")) {
						steps.push(next.width);
						events.push("input");
						const result = fixture.endsWith("Return") && steps.length === 2 ? initial : zoomed;
						flushSync(() => setCrop(result));
						return;
					}
					if (details.reason === "drag" && (fixture.endsWith("Repeat") || fixture.endsWith("Return"))) {
						const y = next.y === 60 ? 64 : 70;
						setCrop((previous) => (previous?.y === y ? previous : { ...next, y }));
						return;
					}
					setCrop(next);
				}}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}:${next.width}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<ImageCropperSelection aria-label="Selection">
						{isBox && <ImageCropperHandle position="n" aria-label="Top edge" />}
					</ImageCropperSelection>
				</ImageCropperViewport>
				<ImageCropperZoom aria-label="Zoom" />
				<ImageCropperFlip>Flip</ImageCropperFlip>
				<ImageCropperRotate>Rotate</ImageCropperRotate>
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</div>
	);
}
