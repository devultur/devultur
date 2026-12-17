import { useRef, useState } from "react";
import {
	createImageCropperController,
	ImageCropper,
	ImageCropperConfirm,
	ImageCropperImage,
	type ImageCropperProps,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";

function photo() {
	const canvas = document.createElement("canvas");
	canvas.width = 1000;
	canvas.height = 600;
	const context = canvas.getContext("2d")!;
	context.fillStyle = "#251947";
	context.fillRect(0, 0, 1000, 600);
	context.fillStyle = "#ffda00";
	context.fillRect(100, 43, 400, 1);
	context.fillStyle = "#01aaff";
	context.fillRect(500, 43, 400, 1);
	return canvas.toDataURL();
}

export function StepOrder({ mode }: { mode: "box" | "frame" }) {
	const [controller] = useState(createImageCropperController);
	const [source] = useState(photo);
	const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
	const [events, setEvents] = useState<string[]>([]);
	const redirect = useRef(false);
	const [result, setResult] = useState("");
	const [pixel, setPixel] = useState("");
	function substitute() {
		redirect.current = true;
		const moved = controller.setCrop({ x: 100, y: 40, width: 800, height: 480 });
		const flipped = controller.flip();
		setResult([moved, flipped].join());
	}
	function apply() {
		const move = controller.setCrop({ x: 100, y: 43, width: 800, height: 480 });
		const flip = controller.flip();
		setResult([move, flip].join());
	}
	async function inspect(file: File) {
		const image = await createImageBitmap(file);
		try {
			const context = document.createElement("canvas").getContext("2d")!;
			context.drawImage(image, 0, 0);
			setPixel([image.width, image.height, ...context.getImageData(0, 0, 1, 1).data].join());
		} finally {
			image.close();
		}
	}
	return (
		<>
			<button type="button" onClick={apply}>
				Apply both
			</button>
			<button type="button" onClick={substitute}>
				Substitute
			</button>
			<ImageCropper
				src={source}
				controller={controller}
				mode={mode}
				crop={crop}
				onCropChange={(next, details) => {
					if (redirect.current && next.flipX) {
						redirect.current = false;
						details.cancel();
						controller.flip("vertical");
						return;
					}
					setCrop(next);
				}}
				onCropCommit={(next) => setEvents((prior) => [...prior, [next.y, next.flipX].join(":")])}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Rows" />
				</ImageCropperViewport>
				<ImageCropperConfirm outputFormat="png" onCrop={inspect}>
					Encode
				</ImageCropperConfirm>
			</ImageCropper>
			<output
				data-result={result}
				data-crop={[crop?.y, crop?.flipX].join()}
				data-vertical={String(crop?.flipY)}
				data-events={events.join()}
			>
				{pixel}
			</output>
		</>
	);
}
