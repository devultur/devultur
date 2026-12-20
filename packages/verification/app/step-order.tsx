import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
	createImageCropperController,
	ImageCropper,
	ImageCropperConfirm,
	ImageCropperImage,
	type ImageCropperProps,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";

export function photo() {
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
	context.fillStyle = "#00bb66";
	context.fillRect(800, 35, 100, 1);
	return canvas.toDataURL();
}

function Follow({
	controller,
	ready,
	vertical = false,
	zoom = false,
}: {
	controller: ReturnType<typeof createImageCropperController>;
	ready: boolean;
	vertical?: boolean;
	zoom?: boolean;
}) {
	useLayoutEffect(() => {
		if (!ready) return;
		controller.flip(vertical ? "vertical" : "horizontal");
		if (zoom) controller.setZoom(6);
	}, [controller, ready, vertical, zoom]);
	return null;
}
export function StepOrder({ mode }: { mode: "box" | "frame" }) {
	const [controller] = useState(createImageCropperController);
	const [source] = useState(photo);
	const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
	const [events, setEvents] = useState<string[]>([]);
	const redirect = useRef(false);
	const correct = useRef(false);
	const [followReady, setFollowReady] = useState(false);
	const [observed, setObserved] = useState("");
	function correctFlip() {
		setPixel("");
		correct.current = true;
		const move = controller.setCrop({ x: 100, y: 39, width: 800, height: 480 });
		const flip = controller.flip();
		setResult([move, flip].join());
	}
	function readSelection() {
		const stored = controller.getCrop();
		setObserved([stored?.y, stored?.flipX].join());
	}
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
			<button type="button" onClick={correctFlip}>
				Correct
			</button>
			<button type="button" onClick={readSelection}>
				Read selection
			</button>
			<button
				type="button"
				onClick={() => {
					correct.current = false;
					controller.setCrop({ x: 100, y: 44, width: 800, height: 480 });
				}}
			>
				Decline follow-up
			</button>
			<button
				type="button"
				onClick={() => {
					controller.setCrop({ x: 100, y: 36, width: 800, height: 480 });
				}}
			>
				Both siblings
			</button>
			<button
				type="button"
				onClick={() => {
					controller.setCrop({ x: 100, y: 49, width: 800, height: 480 });
					controller.setCrop({ x: 100, y: 41, width: 800, height: 480 });
				}}
			>
				Correct before layout
			</button>
			<button type="button" onClick={() => controller.setCrop({ x: 100, y: 33, width: 800, height: 480 })}>
				Change zoom limit
			</button>
			<button type="button" onClick={() => controller.setCrop({ x: 100, y: 32, width: 800, height: 480 })}>
				Disable in layout
			</button>
			<button type="button" onClick={() => controller.setCrop({ x: 100, y: 38, width: 800, height: 480 })}>
				Reject before layout
			</button>
			<button
				type="button"
				onClick={() => {
					controller.setCrop({ x: 100, y: 49, width: 800, height: 480 });
					controller.setCrop({ x: 100, y: 37, width: 800, height: 480 });
				}}
			>
				Keep first step
			</button>
			<button
				type="button"
				onClick={() => {
					for (const y of [49, 51, 49, 37]) controller.setCrop({ x: 100, y, width: 800, height: 480 });
				}}
			>
				Repeat a step
			</button>
			<button
				type="button"
				onClick={() => {
					for (const y of [49, 42]) controller.setCrop({ x: 100, y, width: 800, height: 480 });
				}}
			>
				Decline layout flip
			</button>
			<button
				type="button"
				onClick={() => {
					for (const y of [49, 60]) controller.setCrop({ x: 100, y, width: 800, height: 480 });
				}}
			>
				Accept return
			</button>
			<Follow controller={controller} ready={followReady} />
			<Follow controller={controller} ready={crop?.y === 34 || crop?.y === 32} />
			<Follow controller={controller} zoom ready={crop?.y === 33} />
			<Follow controller={controller} ready={crop?.y === 44} />
			<Follow controller={controller} ready={crop?.y === 36} />
			<ImageCropper
				src={source}
				controller={controller}
				mode={mode}
				disabled={crop?.y === 32}
				maxZoom={crop?.y === 33 ? 2 : 10}
				crop={crop}
				onCropChange={(next, details) => {
					if (next.y === 60 && !next.flipX && details.reason === "imperative")
						return flushSync(() => {
							setCrop(next);
							setFollowReady(true);
						});
					if (next.y === 31 && next.flipX) return;
					if (next.y === 42 && !next.flipX)
						return flushSync(() => {
							setCrop({ ...next, y: 31 });
							setFollowReady(true);
						});
					if ((next.y === 38 || next.y === 37) && !next.flipX)
						return flushSync(() => {
							setCrop(next.y === 37 ? { ...next, y: 49 } : { ...crop! });
							setFollowReady(true);
						});
					if (next.y === 41) return flushSync(() => setCrop({ ...next, y: 34 }));
					if (next.y === 44 && next.flipX) return setCrop({ ...crop! });
					if (redirect.current && next.flipX) {
						redirect.current = false;
						details.cancel();
						controller.flip("vertical");
						return;
					}
					if (correct.current && next.flipX) return flushSync(() => setCrop({ ...next, y: 35 }));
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
			<Follow controller={controller} vertical ready={crop?.y === 36} />
			<output
				data-width={crop?.width}
				data-observed={observed}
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
