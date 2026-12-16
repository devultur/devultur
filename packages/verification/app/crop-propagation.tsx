import { type PointerEventHandler, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { ImageCropperImage, ImageCropperViewport } from "@devultur/react/image-cropper";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
import { photo } from "./cropper";

export function CropPropagation({
	fixture,
}: {
	fixture: "cropStoppedRelease" | "cropCaptureRelease" | "cropUnmountedHandle" | "cropReplacedRoot";
}) {
	const [source] = useState(() => photo(1000, 600).toDataURL());
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [visible, setVisible] = useState(true);
	const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
	window.cropper = controller;
	window.cropEvents = events;
	const capture = fixture === "cropCaptureRelease";
	const close: PointerEventHandler<HTMLElement> = (event) => {
		events.push("up");
		if (capture || fixture === "cropStoppedRelease") event.stopPropagation();
		if (event.clientX === 501) flushSync(() => setVisible(false));
		else setVisible(false);
	};
	if (!visible) return <p data-crop-y={crop.y}>Closed</p>;
	return (
		<ImageCropper
			src={source}
			controller={controller}
			crop={crop}
			onCropChange={setCrop}
			render={fixture === "cropReplacedRoot" && crop.y < 40 ? <section /> : <div />}
			onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
			onPointerUpCapture={capture ? close : fixture === "cropReplacedRoot" ? () => events.push("capture") : undefined}
			onPointerUp={capture ? undefined : close}
		>
			<ImageCropperViewport>
				<ImageCropperImage alt="Test photo" />
				{(fixture !== "cropUnmountedHandle" || crop.y >= 40) && <ImageCropperHandle position="n" />}
			</ImageCropperViewport>
		</ImageCropper>
	);
}
