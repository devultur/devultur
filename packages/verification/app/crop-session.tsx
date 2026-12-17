import { useEffect, useLayoutEffect, useState } from "react";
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
import type { SessionFixture } from "../crop-session-fixtures";

function marked(tag: number) {
	const canvas = document.createElement("canvas");
	canvas.width = 1000;
	canvas.height = 600;
	const context = canvas.getContext("2d")!;
	const image = context.createImageData(1000, 600);
	for (let i = 0; i < image.data.length; i += 4) {
		const index = i / 4;
		image.data[i] = (index % 1000) % 256;
		image.data[i + 1] = Math.floor(index / 1000) % 256;
		// Blue distinguishes each 256px tile as well as the active photo.
		image.data[i + 2] = tag + ((index % 1000) >> 8) + 4 * (Math.floor(index / 1000) >> 8);
		image.data[i + 3] = 255;
	}
	context.putImageData(image, 0, 0);
	return canvas.toDataURL();
}
const initial = { x: 100, y: 60, width: 800, height: 480 };
const replacement = { x: 200, y: 120, width: 600, height: 360 };
export function Session({ fixture }: { fixture: SessionFixture }) {
	const [sources] = useState(() => [marked(31), marked(67)] as const);
	const [second, setSecond] = useState(false);
	const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [ready, setReady] = useState(false);
	const [controller] = useState(createImageCropperController);
	const free = fixture.includes("Free");
	const box = fixture.includes("Box");
	window.cropEvents = events;
	window.cropper = controller;
	window.cropFiles = files;
	useLayoutEffect(() => {
		if (ready && fixture.endsWith("Layout")) controller.setZoom(2);
	}, [controller, fixture, ready]);
	useEffect(() => {
		if (ready && fixture.endsWith("ZoomEffect"))
			controller.setZoom(2, { reason: "wheel", event: new WheelEvent("wheel") });
		else if (ready && fixture.endsWith("Effect")) controller.setCrop({ ...initial, y: 43 });
	}, [controller, fixture, ready]);
	function reload() {
		flushSync(replace);
		flushSync(() => setSecond(false));
		const image =
			document.querySelector<HTMLImageElement>('[data-slot="image-cropper-image"]') ?? document.querySelector("img")!;
		image.dispatchEvent(new Event("load"));
	}
	function apply() {
		if (fixture.endsWith("Sequence")) {
			controller.setCrop({ ...initial, y: 43 });
			controller.flip();
			return;
		}
		setReady(true);
	}
	function replace() {
		setSecond((current) => !current);
		setCrop(replacement);
	}
	return (
		<>
			<button type="button" onClick={replace}>
				Swap
			</button>
			<button type="button" onClick={apply}>
				Apply
			</button>
			<ImageCropper
				src={sources[second ? 1 : 0]}
				controller={controller}
				onPointerUpCapture={fixture.includes("Reload") ? reload : undefined}
				mode={box ? "box" : "frame"}
				aspectRatio={ready && fixture.endsWith("Ratio") ? 1 : undefined}
				crop={free ? undefined : crop}
				defaultCrop={free ? initial : undefined}
				outputFormat="png"
				onCrop={(file) => {
					files.push(file);
				}}
				onCropChange={(next, details) => {
					if (fixture.includes("Order")) {
						if (fixture.includes("Swap") && details.reason !== "image-load") {
							flushSync(replace);
							if (fixture.endsWith("Back")) flushSync(() => setSecond(false));
							return;
						}
						if (fixture.includes("Reject") && (details.reason === "step-key" || details.reason === "imperative"))
							return details.cancel();
						if (fixture.includes("Nested") && (fixture.includes("ZoomEffect") ? next.width === 500 : next.y === 43)) {
							details.cancel();
							controller.setCrop(replacement);
							return;
						}
						if (!free) setCrop(next);
						return;
					}
					if (fixture.includes("Reason")) return setCrop({ ...next, y: 44 });
					if (fixture.endsWith("Cancel")) {
						details.cancel();
						return replace();
					}
					if (fixture.endsWith("RoundTrip")) {
						flushSync(replace);
						flushSync(() => setSecond(false));
						return;
					}
					if (fixture.endsWith("Photo") || fixture.endsWith("Controller")) return replace();
					if (ready) return setCrop({ ...next, y: Math.floor(next.y / 16) * 16 });
					setCrop(next);
				}}
				onCropCommit={(next, details) => events.push(`${second ? "b" : "a"}:${details.reason}:${next.width}:${next.y}`)}
			>
				<ImageCropperViewport>
					{(!fixture.endsWith("Loading") || !second || ready) && <ImageCropperImage alt="Photo" />}
					<ImageCropperSelection aria-label="Selection">
						{box && <ImageCropperHandle position="n" aria-label="Top edge" />}
					</ImageCropperSelection>
				</ImageCropperViewport>
				<ImageCropperZoom aria-label="Zoom" />
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</>
	);
}
