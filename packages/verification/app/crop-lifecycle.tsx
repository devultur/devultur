import { type ComponentPropsWithRef, startTransition, useState } from "react";
import { flushSync } from "react-dom";
import { createImageCropperController, ImageCropper } from "@devultur/react";
import {
	ImageCropperConfirm,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";
import { ImageCropperHandle as SdkHandle, ImageCropperSelection as SdkSelection } from "@ui-sdk/react/image-cropper";
import { photo } from "./cropper";

type GestureFixture =
	| "cropRenderPress"
	| "cropSdkPress"
	| "cropSdkRenderPress"
	| "cropSdkAncestorPress"
	| "cropHandleAncestorParallel"
	| "cropSmallerOrigin"
	| "cropRejectOnce"
	| "cropPressCapture"
	| "cropPressHandler"
	| "cropAncestorOwner"
	| "cropRenderOwner"
	| "cropLateOwner"
	| "cropHandoffOwner"
	| "cropDelayedRoot"
	| "cropBatchedOwner"
	| "cropDuringRelease"
	| "cropControlledRestore"
	| "cropCloseOnRelease"
	| "cropOuterClose"
	| "cropPendingSave"
	| "cropReleaseControlled"
	| "cropRelease"
	| "cropRootRender"
	| "cropOwnerPress"
	| "cropUnmount"
	| "cropFrozenUnmount"
	| "cropSdkHandle"
	| "cropSdkSelection";

function DelayedRoot({ enabled, ...props }: ComponentPropsWithRef<"div"> & { enabled: boolean }) {
	return enabled ? <div {...props} /> : null;
}

export function GestureLifecycle({ fixture }: { fixture: GestureFixture }) {
	const delayed = fixture === "cropDelayedRoot";
	const closing = fixture === "cropHandoffOwner" || fixture === "cropLateOwner";
	const [late, setLate] = useState(false);
	const closesHere = fixture === "cropHandoffOwner" || late;
	const owner = closing || fixture === "cropAncestorOwner" || fixture === "cropRenderOwner";
	const pressEdit = fixture === "cropPressCapture" || fixture === "cropPressHandler";
	const outerClose = fixture === "cropOuterClose" || fixture === "cropAncestorOwner";
	const [enabled, setEnabled] = useState(false);
	const duringRelease = fixture === "cropDuringRelease" || fixture === "cropBatchedOwner";
	const pendingSave = fixture === "cropPendingSave" || fixture === "cropCloseOnRelease";
	const [save] = useState(() => {
		let resolve!: () => void;
		const promise = new Promise<void>((finish) => {
			resolve = finish;
		});
		return { promise, resolve };
	});
	const controlled =
		outerClose ||
		delayed ||
		owner ||
		pressEdit ||
		pendingSave ||
		duringRelease ||
		fixture === "cropReleaseControlled" ||
		fixture === "cropControlledRestore";
	const release = controlled || fixture === "cropRelease";
	const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
	const [controller] = useState(createImageCropperController);
	const [events] = useState<string[]>([]);
	const [files] = useState<File[]>([]);
	const [source, setSource] = useState(() => photo(1000, 600).toDataURL());
	const [mounted, setMounted] = useState(true);
	const replacement = fixture === "cropUnmount" || fixture === "cropSdkHandle";
	const sdkPress = fixture === "cropSdkPress" || fixture === "cropSdkRenderPress";
	const editOnPress = sdkPress || fixture === "cropRenderPress" || fixture === "cropOwnerPress";
	const smaller = fixture === "cropSmallerOrigin" || fixture === "cropRejectOnce";
	const ancestorPress = smaller || fixture === "cropSdkAncestorPress" || fixture === "cropHandleAncestorParallel";
	const Selection = fixture === "cropSdkSelection" || sdkPress || ancestorPress ? SdkSelection : ImageCropperSelection;
	window.cropper = controller;
	window.cropEvents = events;
	window.cropFiles = files;
	if (!mounted) return <p data-crop-y={crop.y}>Unmounted</p>;
	function handlePress() {
		if (events.includes("pressed")) {
			events.push("second");
			setCrop({ ...crop, y: 44, height: 496 });
		} else events.push("pressed");
	}
	const viewport = (
		<ImageCropperViewport
			onPointerDown={
				ancestorPress ? () => controller.setCrop({ ...controller.getCrop()!, x: smaller ? 40 : 120 }) : undefined
			}
		>
			<ImageCropperImage alt="Photo" crossOrigin="anonymous" />
			<Selection
				aria-label="Crop"
				onPointerDown={(event) => {
					if (!editOnPress) return;
					if (fixture === "cropSdkPress") event.stopPropagation();
					const crop = controller.getCrop()!;
					controller.setCrop({ ...crop, x: crop.x === 100 ? 120 : 100 });
				}}
			/>
			{(release || smaller || fixture === "cropSdkHandle" || fixture === "cropHandleAncestorParallel") && (
				<SdkHandle position="n" onPointerDown={fixture === "cropPressHandler" ? handlePress : undefined} />
			)}
		</ImageCropperViewport>
	);
	const renderViewport =
		fixture === "cropRootRender" || fixture === "cropRenderPress" || fixture === "cropSdkRenderPress";
	return (
		<>
			<button type="button" onClick={() => setMounted(false)}>
				Unmount
			</button>
			<button type="button" onClick={() => setSource(photo(880, 600).toDataURL())}>
				Replace photo
			</button>
			{pendingSave && (
				<>
					<button type="button" onClick={() => setCrop({ ...crop, y: 20, height: 520 })}>
						Later crop
					</button>
					<button type="button" onClick={() => save.resolve()}>
						Finish save
					</button>
				</>
			)}
			{delayed && (
				<button type="button" onClick={() => setEnabled(true)}>
					Mount editor
				</button>
			)}
			<div onPointerUp={outerClose ? () => setMounted(false) : undefined}>
				<ImageCropper
					aria-label="Photo"
					onPointerDownCapture={fixture === "cropPressCapture" ? handlePress : undefined}
					controller={controller}
					src={source}
					crop={controlled ? crop : undefined}
					aspectRatio={smaller ? 5 / 3 : undefined}
					outputFormat="png"
					render={
						fixture === "cropRenderOwner" ? (
							<div onPointerUp={() => setMounted(false)} />
						) : delayed ? (
							<DelayedRoot enabled={enabled} />
						) : renderViewport ? (
							({ children, ...props }) => (
								<div {...props}>
									{viewport}
									{children}
								</div>
							)
						) : undefined
					}
					onPointerUp={
						closesHere || fixture === "cropCloseOnRelease" || fixture === "cropDuringRelease"
							? (event) => {
									if (pendingSave && event.pointerId === 2) events.push(`up:${event.pointerType}:${event.pointerId}`);
									if (closing || fixture === "cropCloseOnRelease") {
										if (event.clientX === 501) flushSync(() => setMounted(false));
										else setMounted(false);
										return;
									}
									if (!duringRelease || event.clientY !== 77) return;
									flushSync(() => setCrop({ ...crop, y: 44, height: 496 }));
									events.push("owner-up");
								}
							: undefined
					}
					onCropChange={(crop, details) => {
						if (owner && (crop.y === 39 || crop.y === 38)) {
							const y = crop.y === 39 ? 41 : 44;
							setCrop({ ...crop, y, height: 540 - y });
							return;
						}
						if (duringRelease && (crop.y === 29 || crop.y === 31)) {
							if (crop.y === 29) details.cancel();
							setCrop({ ...crop, y: 44, height: 496 });
							events.push(details.canceled ? "cancelled" : "replaced");
							return;
						}
						if (duringRelease && crop.y === 32) {
							setCrop({ ...crop, y: 41, height: 499 });
							events.push("reset");
							return;
						}
						if (duringRelease && crop.y === 30) {
							details.cancel();
							flushSync(() => setCrop({ ...crop, y: 41, height: 499 }));
							events.push("owner-change");
							return;
						}
						if (fixture === "cropControlledRestore" && crop.y === 30) {
							details.cancel();
							setCrop({ ...crop, y: 41, height: 499 });
							events.push("restored");
							return;
						}
						if (controlled) setCrop(crop);
						if (fixture === "cropRejectOnce" && details.reason === "drag" && crop.x === 40) {
							if (!events.includes("reject")) details.cancel();
							events.push("reject");
						}
						if (details.reason === "image-load" && events.length) details.cancel();
					}}
					onCropCommit={(crop, details) => {
						if (fixture === "cropLateOwner" && details.reason === "step-key") setLate(true);
						if (pendingSave && details.reason === "step-key")
							startTransition(async () => {
								await save.promise;
								events.push("saved");
							});
						if (!window.savedCrop || (editOnPress && details.reason === "imperative"))
							window.savedCrop = replacement ? crop : Object.freeze(crop);
						events.push(release ? `${details.reason}:${crop.y}:${crop.height}` : `commit:${crop.x}`);
						if (fixture === "cropRelease" && details.reason === "drag") events.push(`source:${details.source}`);
					}}
					onCrop={(file) => {
						files.push(file);
						events.push("export");
					}}
				>
					{!renderViewport && viewport}
					<ImageCropperConfirm>Confirm</ImageCropperConfirm>
				</ImageCropper>
			</div>
		</>
	);
}
