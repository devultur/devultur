import { useState } from "react";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import {
	ImageCropperConfirm,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";
import { photo } from "./cropper";

type GestureFixture = "cropOwnerPress" | "cropUnmount" | "cropFrozenUnmount";

export function GestureLifecycle({ fixture }: { fixture: GestureFixture }) {
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [source, setSource] = useState(() => photo(1000, 600).toDataURL());
	const [mounted, setMounted] = useState(true);
	const replacement = fixture === "cropUnmount";
	window.cropper = controller;
	window.cropEvents = events;
	if (!mounted) return <p>Unmounted</p>;
	return (
		<>
			<button type="button" onClick={() => setMounted(false)}>
				Unmount
			</button>
			<button type="button" onClick={() => setSource(photo(880, 600).toDataURL())}>
				Replace photo
			</button>
			<ImageCropper
				aria-label="Photo"
				controller={controller}
				src={source}
				onCropChange={(_, details) => {
					if (details.reason === "image-load" && events.length) details.cancel();
				}}
				onCropCommit={(crop) => {
					window.savedCrop = replacement ? crop : Object.freeze(crop);
					events.push(`commit:${crop.x}`);
				}}
				onCrop={() => events.push("export")}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" crossOrigin="anonymous" />
					<ImageCropperSelection
						aria-label="Crop"
						onPointerDown={() => {
							if (fixture !== "cropOwnerPress") return;
							const crop = controller.getCrop()!;
							controller.setCrop({ ...crop, x: crop.x === 100 ? 120 : 100 });
						}}
					/>
				</ImageCropperViewport>
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</>
	);
}
