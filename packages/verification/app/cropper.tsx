import { useEffect, useState } from "react";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { CropUpload } from "../../convex/src/crop-upload";
import { cropUploadLabels, imageCropperLabels } from "../../convex/src/locales/es";

export function CancelSelection() {
	const [phase, setPhase] = useState(0);
	const [events] = useState<string[]>([]);
	const [larger] = useState(() => photo(240, 135).toDataURL());
	window.cropEvents = events;
	return (
		<>
			<button type="button" onClick={() => setPhase(phase + 1)}>
				Next photo
			</button>
			<ImageCropper
				src={phase === 3 ? larger : `/sprite.png?phase=${phase}`}
				aspectRatio={phase === 4 ? 1 : 16 / 9}
				onCropChange={(crop, details) => {
					if (details.reason !== "image-load") return;
					if (phase !== 1) details.cancel();
					events.push(`${details.canceled ? "cancelled" : "accepted"}:${crop.width}`);
				}}
				onCropCommit={(crop, details) => events.push(`commit:${details.reason}:${crop.width}`)}
				onCrop={() => events.push("baked")}
			/>
		</>
	);
}

export function UploadPhoto() {
	const [isSpanish, setSpanish] = useState(true);
	useEffect(() => {
		window.cropFiles = [];
		window.cropEvents = [];
	}, []);
	return (
		<>
			<button type="button" onClick={() => setSpanish(false)}>
				English
			</button>
			<CropUpload
				labels={isSpanish ? cropUploadLabels : undefined}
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
		</>
	);
}

type CropFixture =
	| "cropBox"
	| "cropFrame"
	| "cropReject"
	| "cropTurn"
	| "cropControlled"
	| "cropInitial"
	| "cropTurnWide"
	| "cropTurnFree";
declare global {
	interface Window {
		cropper: ReturnType<typeof createImageCropperController>;
		cropFiles: File[];
		cropEvents: string[];
		finishCrop?: () => void;
	}
}

function photo(width: number, height: number) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d")!;
	context.fillStyle = "#f00";
	context.fillRect(0, 0, 210, height);
	context.fillStyle = "#00f";
	context.fillRect(210, 0, width - 210, height);
	return canvas;
}

function preparePhoto(show: (file: File) => void, fixture: CropFixture) {
	const canvas =
		fixture === "cropTurnWide" ? photo(1600, 900) : fixture === "cropTurnFree" ? photo(800, 600) : photo(400, 300);
	canvas.toBlob((blob) => {
		if (!blob) throw Error("Could not create a synthetic photo");
		show(new File([blob], "sample.png", { type: blob.type }));
	});
}

export function CropPhoto({ fixture }: { fixture: CropFixture }) {
	const [controller] = useState(createImageCropperController);
	const [file, setFile] = useState<File>();
	const [isSpanish, setSpanish] = useState(fixture === "cropInitial");
	const isFrame = fixture === "cropFrame";
	const shouldReject = fixture === "cropReject";
	const shouldTurn = fixture === "cropTurn" || fixture === "cropControlled" || fixture === "cropTurnWide";
	const minimums: Partial<Record<CropFixture, number>> = {
		cropReject: 200,
		cropTurn: 320,
		cropControlled: 320,
		cropTurnWide: 1280,
		cropTurnFree: 550,
	};
	useEffect(() => {
		window.cropper = controller;
		window.cropEvents = [];
		window.cropFiles = [];
		if (!shouldReject) preparePhoto(setFile, fixture);
	}, [controller, shouldReject, fixture]);
	return (
		<>
			{isSpanish && (
				<button type="button" onClick={() => setSpanish(false)}>
					English
				</button>
			)}
			<ImageCropper
				controller={controller}
				labels={isSpanish ? imageCropperLabels : undefined}
				defaultCrop={fixture === "cropInitial" ? { x: 12, y: 20, width: 160, height: 160 } : undefined}
				src={shouldReject ? "/sprite.png" : file}
				mode={isFrame ? "frame" : "box"}
				shape={isFrame ? "circle" : "rectangle"}
				aspectRatio={shouldTurn ? 16 / 9 : fixture === "cropTurnFree" ? undefined : 1}
				crop={fixture === "cropControlled" ? { x: 0, y: 0, width: 320, height: 180, rotation: 90 } : undefined}
				maxZoom={3}
				minWidth={minimums[fixture]}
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
		</>
	);
}
