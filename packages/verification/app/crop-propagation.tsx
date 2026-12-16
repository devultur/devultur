import { type PointerEventHandler, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { ImageCropperImage, ImageCropperViewport } from "@devultur/react/image-cropper";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
import { photo } from "./cropper";

export function CropPropagation({
	fixture,
}: {
	fixture:
		| "cropAncestorUnmountedHandle"
		| "cropRenderUnmountedHandle"
		| "cropViewportUnmountedHandle"
		| "cropCaptureCloseWithBubble"
		| "cropStoppedRelease"
		| "cropOpenRelease"
		| "cropStoppedOpen"
		| "cropCaptureRelease"
		| "cropUnmountedHandle"
		| "cropPhotoOnRelease"
		| "cropReplacedPhoto"
		| "cropReplacedRoot";
}) {
	const [source, setSource] = useState(() => photo(1000, 600).toDataURL());
	const [other] = useState(() =>
		fixture === "cropReplacedPhoto" ? photo(1000, 600).toDataURL("image/jpeg") : undefined,
	);
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [visible, setVisible] = useState(true);
	const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
	window.cropper = controller;
	window.cropEvents = events;
	const both = fixture === "cropCaptureCloseWithBubble";
	const outer = fixture === "cropAncestorUnmountedHandle";
	const rendered = fixture === "cropRenderUnmountedHandle";
	const viewport = fixture === "cropViewportUnmountedHandle";
	const hideHandle = outer || viewport || fixture === "cropUnmountedHandle";
	const Root = (rendered || other || fixture === "cropReplacedRoot") && crop.y < 40 ? "section" : "div";
	const capture = fixture === "cropCaptureRelease";
	const close: PointerEventHandler<HTMLElement> = (event) => {
		events.push("up");
		if (fixture === "cropPhotoOnRelease") {
			setSource(photo(1000, 600).toDataURL("image/jpeg"));
			return;
		}
		if (fixture === "cropOpenRelease") return;
		if (fixture === "cropStoppedOpen") return event.stopPropagation();
		if (capture || fixture === "cropStoppedRelease") event.stopPropagation();
		if (event.clientX === 501) flushSync(() => setVisible(false));
		else setVisible(false);
	};
	if (!visible) return <p data-crop-y={crop.y}>Closed</p>;
	return (
		<div onPointerUp={outer ? close : undefined}>
			<ImageCropper
				src={other && crop.y < 40 ? other : source}
				controller={controller}
				onDoubleClick={
					fixture === "cropStoppedOpen" || fixture === "cropOpenRelease"
						? () => {
								events.push("parent");
								setCrop({ x: 100, y: 44, width: 800, height: 496 });
							}
						: undefined
				}
				crop={crop}
				onCropChange={(next) => setCrop(both && next.y === 39 ? { ...next, y: 44, height: 496 } : next)}
				render={<Root onPointerUp={rendered ? close : undefined} />}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
				onPointerUpCapture={
					capture || both ? close : fixture === "cropReplacedRoot" ? () => events.push("capture") : undefined
				}
				onPointerUp={both ? () => events.push("bubble") : capture || outer || rendered || viewport ? undefined : close}
			>
				<ImageCropperViewport onPointerUp={viewport ? close : undefined}>
					<ImageCropperImage alt="Test photo" />
					{(!hideHandle || crop.y >= 40) && <ImageCropperHandle position="n" />}
				</ImageCropperViewport>
			</ImageCropper>
		</div>
	);
}
