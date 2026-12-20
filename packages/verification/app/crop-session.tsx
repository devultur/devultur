import { useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "@devultur/react";
import {
	ImageCropperConfirm,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
	ImageCropperZoom,
} from "@devultur/react/image-cropper";
import type { SessionFixture } from "../crop-session-fixtures";

function marked(tag: number, width = 1000) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = 600;
	const context = canvas.getContext("2d")!;
	const image = context.createImageData(width, 600);
	for (let i = 0; i < image.data.length; i += 4) {
		const index = i / 4;
		image.data[i] = (index % width) % 256;
		image.data[i + 1] = Math.floor(index / width) % 256;
		// Blue distinguishes each 256px tile as well as the active photo.
		image.data[i + 2] = tag + ((index % width) >> 8) + 4 * (Math.floor(index / width) >> 8);
		image.data[i + 3] = 255;
	}
	context.putImageData(image, 0, 0);
	return canvas.toDataURL();
}
const initial = { x: 100, y: 60, width: 800, height: 480 };
const replacement = { x: 200, y: 120, width: 600, height: 360 };
export function Session({ fixture }: { fixture: SessionFixture }) {
	const [sources] = useState(() => [marked(31), marked(67, fixture.includes("Larger") ? 1200 : 1000)] as const);
	const [revision, remount] = useState(0);
	const [second, setSecond] = useState(false);
	const [label, setLabel] = useState("A");
	const [gap, setGap] = useState(false);
	const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [ready, setReady] = useState(false);
	const [controller] = useState(createImageCropperController);
	const empty = fixture.includes("Empty") && second;
	const free = fixture.includes("Free");
	const box = fixture.includes("Box");
	const correctNested = fixture.includes("Nested") && !fixture.includes("Continuous");
	window.cropEvents = events;
	window.cropper = controller;
	window.cropFiles = files;
	useLayoutEffect(() => {
		if (ready && fixture.endsWith("Layout")) controller.setZoom(2);
	}, [controller, fixture, ready]);
	useEffect(() => {
		if (ready && fixture.endsWith("ZoomEffect"))
			controller.setZoom(2, { reason: "wheel", event: new WheelEvent("wheel") });
		else if (ready && fixture.endsWith("Effect")) controller.setCrop({ ...initial, y: 43 });
	}, [controller, fixture, ready]);
	function reload() {
		flushSync(replace);
		flushSync(() => setSecond(false));
		const image =
			document.querySelector<HTMLImageElement>('[data-slot="image-cropper-image"]') ?? document.querySelector("img")!;
		image.dispatchEvent(new Event("load"));
	}
	function pair() {
		if (fixture.includes("Batch")) flushSync(() => setLabel("B"));
		const moved = controller.setCrop({ ...initial, y: 43 });
		const flipped = controller.flip();
		if (fixture.includes("Batch")) events.push(`result:${moved}:${flipped}`);
	}
	function apply() {
		if (fixture.includes("Sync")) return flushSync(() => setReady(true));
		if (fixture.endsWith("Sequence") || fixture.endsWith("StopFlip")) {
			pair();
			return;
		}
		setReady(true);
	}
	function replace() {
		setSecond((current) => !current);
		setCrop(replacement);
	}
	return (
		<>
			{fixture.includes("Reenter") && (
				<button type="button" onClick={() => setGap(!gap)}>
					Toggle source
				</button>
			)}
			{fixture.includes("Remount") && (
				<button type="button" onClick={() => remount(1)}>
					Remount
				</button>
			)}
			<button type="button" onClick={replace}>
				Swap
			</button>
			<button
				type="button"
				onClick={apply}
				onPointerMove={fixture.includes("SyncPointer") ? apply : fixture.endsWith("Move") ? pair : undefined}
				onWheel={fixture.includes("SyncWheel") ? apply : fixture.endsWith("WheelEvent") ? pair : undefined}
				onScroll={fixture.endsWith("Scroll") ? pair : undefined}
			>
				Apply
			</button>
			<ImageCropper
				key={empty ? "empty" : "ready"}
				src={gap ? null : sources[second ? 1 : 0]}
				maxZoom={fixture.includes("Limit") ? (fixture.includes("Square") ? 10 : 3) : undefined}
				controller={controller}
				aria-label={label}
				onPointerUp={fixture.endsWith("BatchUp") ? pair : undefined}
				onPointerUpCapture={fixture.endsWith("BatchCapture") ? pair : fixture.includes("Reload") ? reload : undefined}
				mode={box ? "box" : "frame"}
				aspectRatio={ready && fixture.endsWith("Ratio") ? 1 : undefined}
				crop={free || empty ? undefined : crop}
				defaultCrop={free && !fixture.includes("Remount") ? initial : undefined}
				outputFormat="png"
				onCrop={(file) => {
					files.push(file);
				}}
				onCropChange={(next, details) => {
					if (fixture.endsWith("StopFlip") && next.flipX) return details.cancel();
					if (empty && details.reason === "image-load") {
						events.push("cancel");
						return details.cancel();
					}
					if (
						fixture.includes("Retain") &&
						(details.reason === "pinch" ||
							details.reason === "drag" ||
							(next.width === 600 && fixture.includes("Label")) ||
							(fixture.includes("Twice") && details.reason === "imperative"))
					)
						return setCrop({ ...crop! });
					if (fixture.endsWith("UndoRatio") && second && details.reason === "image-load") {
						if (fixture.includes("Reenter")) events.push("decline");
						return details.cancel();
					}
					if (fixture.includes("Order")) {
						if (fixture.includes("Decline") && (details.reason === "imperative" || details.reason === "step-key"))
							return setCrop({ ...crop! });
						if (fixture.includes("Swap") && details.reason !== "image-load") {
							flushSync(replace);
							if (fixture.endsWith("Back")) flushSync(() => setSecond(false));
							return;
						}
						if (fixture.includes("Reject") && (details.reason === "step-key" || details.reason === "imperative"))
							return details.cancel();
						if (fixture.includes("Nested") && (fixture.includes("ZoomEffect") ? next.width === 500 : next.y === 43)) {
							details.cancel();
							controller.setCrop(correctNested ? { ...replacement, y: replacement.y + 5 } : replacement);
							return;
						}
						// A correction must survive the canceled outer command even when the
						// owner renders a different rectangle from the nested request.
						if (correctNested) return setCrop({ ...next, y: Math.floor(next.y / 10) * 10 });
						if (!free) setCrop(next);
						return;
					}
					if (fixture.includes("Reason")) return setCrop({ ...next, y: 44 });
					if (fixture === "cropSessionBoxCancel") {
						details.cancel();
						return replace();
					}
					if (fixture.endsWith("RoundTrip")) {
						flushSync(replace);
						flushSync(() => setSecond(false));
						return;
					}
					if (fixture.endsWith("Photo") || fixture.endsWith("Controller")) return replace();
					if (ready) return setCrop({ ...next, y: Math.floor(next.y / 16) * 16 });
					setCrop(next);
				}}
				onCropCommit={(next, details) => {
					if (fixture.includes("Batch")) {
						events.push([details.reason, next.x, next.y, next.width, next.height, next.flipX].join(":"));
						return;
					}
					if (
						(fixture.endsWith("Arrow") || fixture.endsWith("Flip")) &&
						details.reason !== "wheel" &&
						details.reason !== "zoom-input"
					) {
						events.push(
							[details.reason, next.x, next.y, next.width, next.height, next.rotation, next.flipX, next.flipY].join(
								":",
							),
						);
						return;
					}
					events.push(`${second ? "b" : "a"}:${details.reason}:${next.width}:${next.y}`);
				}}
			>
				<ImageCropperViewport>
					{(!fixture.endsWith("Loading") || !second || ready) && (
						<ImageCropperImage key={revision} data-revision={revision} alt="Photo" />
					)}
					<ImageCropperSelection aria-label="Selection">
						{fixture.includes("Limit") && (
							<ImageCropperHandle position={fixture.endsWith("Right") ? "e" : "s"} aria-label="Boundary" />
						)}
						{box && <ImageCropperHandle position="n" aria-label="Top edge" />}
					</ImageCropperSelection>
				</ImageCropperViewport>
				<ImageCropperZoom aria-label="Zoom" />
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</>
	);
}

// The first proposal for B swaps sources before the SDK returns from loading B.
export function SourceChange({ fixture }: { fixture: SessionFixture }) {
	const [sources] = useState(
		() => [marked(31), marked(67, fixture.includes("Equal") ? 1000 : 1200), marked(101, 1400)] as const,
	);
	const [step, setStep] = useState(0);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [controller] = useState(createImageCropperController);
	const current = step === 0 ? 0 : step === 1 || step === 3 ? 1 : 2;
	window.cropper = controller;
	window.cropEvents = events;
	window.cropFiles = files;
	return (
		<>
			<button
				type="button"
				onClick={() => {
					events.length = 0;
					setStep(1);
				}}
			>
				Swap
			</button>
			<ImageCropper
				src={sources[current]}
				mode={fixture.includes("Box") ? "box" : "frame"}
				controller={controller}
				outputFormat="png"
				onCrop={(file) => {
					files.push(file);
				}}
				onCropChange={(next, details) => {
					events.push(
						`ask:${current}:${details.reason}:${next.x}:${next.y}:${next.width}:${next.height}:${next.rotation}:${next.flipX}:${next.flipY}`,
					);
					if (step !== 1) return;
					if (fixture.includes("Cancel")) details.cancel();
					flushSync(() => setStep(2));
					if (fixture.endsWith("Back")) flushSync(() => setStep(3));
				}}
				onCropCommit={(next, details) =>
					events.push(
						`save:${current}:${details.reason}:${next.x}:${next.y}:${next.width}:${next.height}:${next.rotation}:${next.flipX}:${next.flipY}`,
					)
				}
			>
				<ImageCropperViewport>
					<ImageCropperImage key={step} data-phase={step} alt="Photo" />
					<ImageCropperSelection aria-label="Selection" />
				</ImageCropperViewport>
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</ImageCropper>
		</>
	);
}
