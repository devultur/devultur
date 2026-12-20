import { useEffect, useState } from "react";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import {
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";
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

export function AlternativeSelection() {
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [source, setSource] = useState(() => photo(800, 600).toDataURL());
	window.cropper = controller;
	window.cropEvents = events;
	window.cropFiles = files;
	return (
		<>
			<button type="button" onClick={() => setSource(photo(400, 300).toDataURL())}>
				Replace photo
			</button>
			<ImageCropper
				src={source}
				controller={controller}
				outputFormat="png"
				onCropChange={(_, details) => {
					if (details.reason !== "image-load" || !events.length) return;
					details.cancel();
					controller.setCrop({ x: 11, y: 22, width: 160, height: 160 });
				}}
				onCropCommit={(crop, details) => events.push(`${details.reason}:${crop.width}`)}
				onCrop={(file) => files.push(file)}
			/>
		</>
	);
}

export function CustomHandles() {
	const [controller] = useState(createImageCropperController);
	const [source] = useState(() => photo(1600, 900).toDataURL());
	window.cropper = controller;
	return (
		<ImageCropper src={source} controller={controller} aspectRatio={16 / 9} minWidth={1280} aria-label="Cover">
			<ImageCropperViewport>
				<ImageCropperImage alt="Cover" crossOrigin="anonymous" />
				<ImageCropperSelection aria-label="Crop" />
				<ImageCropperHandle position="e" aria-label="Right edge" render={<span />} />
				<ImageCropperHandle position="n" aria-label="Top edge" />
			</ImageCropperViewport>
		</ImageCropper>
	);
}

type ReplacementFixture =
	| "cropRejectOrigin"
	| "cropStepped"
	| "cropSaved"
	| "cropFrozen"
	| "cropMinimum"
	| "cropEdges"
	| "cropPinned"
	| "cropShort"
	| "cropRounded"
	| "cropHalfPixel";
export function ReplacementMinimum({ fixture }: { fixture: ReplacementFixture }) {
	const pinned = fixture === "cropPinned";
	const atLimit = fixture !== "cropMinimum";
	const short = fixture === "cropShort";
	const rejectOrigin = fixture === "cropRejectOrigin";
	const smaller = fixture === "cropSaved" || fixture === "cropFrozen" || rejectOrigin;
	const sizes: Partial<Record<ReplacementFixture, [number, number, number]>> = {
		cropHalfPixel: [1200, 900, 1080],
		cropRounded: [1000, 600, 856],
		cropStepped: [200, 120, 168],
	};
	const [initialWidth, height, edgeWidth] = sizes[fixture] ?? [short ? 800 : atLimit ? 1000 : 818, 600, 854];
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [first] = useState(() => photo(initialWidth, height).toDataURL());
	const [second] = useState(() => {
		const canvas = photo(smaller ? 880 : atLimit ? initialWidth + 10 : initialWidth, height);
		canvas.getContext("2d")!.clearRect(0, 0, 1, 1);
		return canvas.toDataURL();
	});
	const [replaced, setReplaced] = useState(false);
	window.cropper = controller;
	window.cropEvents = events;
	window.cropFiles = files;
	return (
		<>
			{pinned && (
				<button type="button" onClick={() => controller.setCrop({ x: 73, y: 0, width: 854, height: 480 })}>
					Move to top
				</button>
			)}
			<button type="button" onClick={() => setReplaced(true)}>
				Replace photo
			</button>
			<ImageCropper
				src={replaced ? second : first}
				minWidth={short || smaller ? undefined : atLimit ? edgeWidth : replaced ? 655 : 320}
				minHeight={short ? 640 : undefined}
				controller={controller}
				aspectRatio={short || smaller ? undefined : 16 / 9}
				outputFormat="png"
				onCropChange={(crop, details) => {
					if (atLimit && replaced && details.reason === "image-load") details.cancel();
					if (rejectOrigin && replaced && crop.x + crop.width > 880) {
						details.cancel();
						events.push(`rejected-origin:${crop.x}`);
					}
					events.push(`${details.canceled ? "cancelled" : "proposal"}:${crop.width}`);
				}}
				onCropCommit={(crop) => {
					if (!replaced && smaller && !window.savedCrop)
						window.savedCrop = fixture === "cropFrozen" ? Object.freeze(crop) : crop;
					events.push(`commit:${crop.width}`);
					if (rejectOrigin && replaced) events.push(`accepted-x:${crop.x}`);
				}}
				onReject={(reason) => events.push(reason)}
				onCrop={(file) => {
					files.push(file);
					events.push("export");
				}}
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
	| "cropTurnOdd"
	| "cropRestoreFree"
	| "cropTurnFree";
declare global {
	interface Window {
		cropper: ReturnType<typeof createImageCropperController>;
		savedCrop?: ReturnType<Window["cropper"]["getCrop"]>;
		cropFiles: File[];
		cropEvents: string[];
		finishCrop?: () => void;
	}
}

export function photo(width: number, height: number) {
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
	const sizes: Partial<Record<CropFixture, [number, number]>> = {
		cropTurnWide: [1600, 900],
		cropTurnOdd: [800, 601],
		cropRestoreFree: [800, 600],
		cropTurnFree: [800, 600],
	};
	const [width, height] = sizes[fixture] ?? [400, 300];
	const canvas = photo(width, height);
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
	const shouldTurn =
		fixture === "cropTurn" || fixture === "cropControlled" || fixture === "cropTurnWide" || fixture === "cropTurnOdd";
	const minimums: Partial<Record<CropFixture, number>> = {
		cropReject: 200,
		cropTurn: 320,
		cropControlled: 320,
		cropTurnWide: 1280,
		cropTurnOdd: 640,
		cropRestoreFree: 640,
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
				aspectRatio={shouldTurn ? 16 / 9 : fixture === "cropTurnFree" || fixture === "cropRestoreFree" ? undefined : 1}
				crop={fixture === "cropControlled" ? { x: 0, y: 0, width: 320, height: 180, rotation: 90 } : undefined}
				maxZoom={fixture === "cropRestoreFree" ? 10 : 3}
				minWidth={minimums[fixture]}
				maxWidth={fixture === "cropRestoreFree" || fixture === "cropTurnOdd" ? 640 : 96}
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
