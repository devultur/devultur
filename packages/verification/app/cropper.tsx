import { useEffect, useState } from "react";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { CropUpload } from "../../convex/src/crop-upload";
import { cropUploadLabels } from "../../convex/src/locales/es";

export function UploadPhoto() {
	useEffect(() => {
		window.cropFiles = [];
	}, []);
	return (
		<CropUpload labels={cropUploadLabels} aspectRatio={1} maxWidth={36} outputFormat="png">
			{({ pickFile }) => (
				<button type="button" onClick={pickFile}>
					Pick photo
				</button>
			)}
		</CropUpload>
	);
}

type CropFixture = "cropBox" | "cropFrame" | "cropReject";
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
			aspectRatio={1}
			maxZoom={3}
			minWidth={shouldReject ? 200 : undefined}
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
