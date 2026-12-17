import { Children, type PointerEventHandler, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import { ImageCropperConfirm, ImageCropperImage, ImageCropperViewport } from "@devultur/react/image-cropper";
import { ImageCropperHandle } from "@ui-sdk/react/image-cropper";
import type { RenderFixture } from "../fixtures";
import { photo } from "./cropper";

declare global {
	interface Window {
		editAfterRelease: (sync: boolean) => void;
	}
}
export function RenderInputs({ fixture }: { fixture: RenderFixture }) {
	const [source] = useState(() => {
		const canvas = photo(1000, 600);
		const context = canvas.getContext("2d")!;
		context.fillStyle = "#0f0";
		context.fillRect(0, 44, 210, 1);
		return canvas.toDataURL();
	});
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [controller] = useState(createImageCropperController);
	const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
	const changed = crop.y === 44;
	const reading = fixture.startsWith("cropRead");
	const stop: PointerEventHandler<HTMLElement> = (event) => {
		event.nativeEvent.stopImmediatePropagation();
		const update = () => select(event.clientX === 501 ? 41 : 43);
		if (event.altKey) update();
		else flushSync(update);
	};
	const child = fixture === "cropRenderChild";
	const select = (y: number) => setCrop({ x: 100, y, width: 800, height: 540 - y });
	window.cropEvents = events;
	window.cropper = controller;
	window.cropFiles = files;
	window.editAfterRelease = (sync) => {
		if (sync) flushSync(() => select(44));
		else select(44);
	};
	return (
		<div onPointerUp={reading ? () => events.push(`read:${controller.getCrop()?.y}`) : undefined}>
			<ImageCropper
				src={source}
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				outputFormat="png"
				onPointerUpCapture={
					reading
						? undefined
						: (event) => {
								if ((event.target as Element).closest('[data-slot="image-cropper-handle"]'))
									flushSync(() => select(44));
							}
				}
				onPointerUp={
					fixture === "cropReadThenEdit"
						? (event) => {
								if (!(event.target as Element).closest('[data-slot="image-cropper-handle"]')) return;
								event.nativeEvent.stopImmediatePropagation();
								select(event.clientX === 501 ? 41 : 43);
							}
						: undefined
				}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}:${value.height}`)}
				onCrop={(file) => {
					files.push(file);
				}}
			>
				<ImageCropperViewport onPointerUpCapture={fixture === "cropReadCapture" ? stop : undefined}>
					<ImageCropperImage alt="Test photo" />
					<ImageCropperHandle
						position="n"
						onPointerUp={fixture === "cropReadHandle" ? stop : undefined}
						data-row={crop.y}
						render={(props) => {
							if (reading || !changed) return <div {...props} />;
							const row = child ? Children.only(props.children).props["data-row"] : props["data-row"];
							return (
								<div
									{...props}
									onPointerUp={() => {
										events.push(`row:${row}`);
										select(row);
									}}
								/>
							);
						}}
					>
						{child && changed ? <span data-row={crop.y} /> : null}
					</ImageCropperHandle>
				</ImageCropperViewport>
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</div>
	);
}
