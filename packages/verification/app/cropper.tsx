import { useEffect, useState } from "react";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { CropUpload } from "../../convex/src/crop-upload";
import { cropUploadLabels } from "../../convex/src/locales/es";

export function UploadPhoto() {
	useEffect(() => {
		window.cropFiles = [];
		window.cropEvents = [];
	}, []);
	return (
		<CropUpload
			labels={cropUploadLabels}
			aspectRatio={1}
			maxWidth={36}
			outputFormat="png"
			onComplete={async () => {
				throw Error("Could not save reference");
			}}
			onError={(error) => window.cropEvents.push(error.message)}
		>
			{({ pickFile }) => (
				<button type="button" onClick={pickFile}>
					Pick photo
				</button>
			)}
		</CropUpload>
	);
}

type CropFixture = "cropBox" | "cropFrame" | "cropReject" | "cropTurn" | "cropControlled";
declare global {
	interface Window {
		cropper: ReturnType<typeof createImageCropperController>;
		cropFiles: File[];
		cropEvents: string[];
		finishCrop?: () => void;
	}
}

function preparePhoto(show: (file: File) => void) {
	const canvas = document.createElement("canvas");
	canvas.width = 400;
	canvas.height = 300;
	const context = canvas.getContext("2d")!;
	context.fillStyle = "#f00";
	context.fillRect(0, 0, 210, 300);
	context.fillStyle = "#00f";
	context.fillRect(210, 0, 190, 300);
	canvas.toBlob((blob) => {
		if (!blob) throw Error("Could not create a synthetic photo");
		show(new File([blob], "sample.png", { type: blob.type }));
	});
}

export function CropPhoto({ fixture }: { fixture: CropFixture }) {
	const [controller] = useState(createImageCropperController);
	const [file, setFile] = useState<File>();
	const isFrame = fixture === "cropFrame";
	const shouldReject = fixture === "cropReject";
	const shouldTurn = fixture === "cropTurn" || fixture === "cropControlled";
	useEffect(() => {
		window.cropper = controller;
		window.cropEvents = [];
		window.cropFiles = [];
		if (!shouldReject) preparePhoto(setFile);
	}, [controller, shouldReject]);
	return (
		<ImageCropper
			controller={controller}
			src={shouldReject ? "/sprite.png" : file}
			mode={isFrame ? "frame" : "box"}
			shape={isFrame ? "circle" : "rectangle"}
			aspectRatio={shouldTurn ? 16 / 9 : 1}
			crop={fixture === "cropControlled" ? { x: 0, y: 0, width: 320, height: 180, rotation: 90 } : undefined}
			maxZoom={3}
			minWidth={shouldReject ? 200 : shouldTurn ? 320 : undefined}
			maxWidth={96}
			outputFormat="png"
			onReject={(reason) => window.cropEvents.push(reason)}
			onError={(error) => window.cropEvents.push(error.message)}
			onCrop={async (baked) => {
				window.cropEvents.push("crop");
				window.cropFiles.push(baked);
				if (fixture === "cropBox")
					await new Promise<void>((resolve) => {
						window.finishCrop = resolve;
					});
			}}
		/>
	);
}
