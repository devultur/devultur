"use client";

import React from "react";
import type { DevulturMedia, Visibility } from "@devultur/core";
import type { MediaUploadState } from "@devultur/react";
import {
	type BakeOutputFormat,
	defaultImageCropperLabels,
	ImageCropper,
	ImageCropperConfirm,
	ImageCropperGrid,
	ImageCropperImage,
	type ImageCropperLabels,
	ImageCropperSelection,
	ImageCropperViewport,
	ImageCropperZoom,
} from "@devultur/react/image-cropper";
import { useMediaUpload } from "./use-media-upload";

export interface CropUploadRenderProps {
	/** The state machine of the full cycle (idle → uploading → ready / failed). */
	state: MediaUploadState;
	/** Opens the file picker. */
	pickFile: () => void;
	/** Selected file waiting to be cropped (`null` if none). */
	pendingFile: File | null;
	/** Cancels the in-progress upload. */
	cancel: () => void;
	/** Returns to idle and clears state (including discarding the pending file). */
	reset: () => void;
}

/** Text of the crop controls; pass your own to localize them. */
export interface CropUploadLabels
	extends Partial<Pick<ImageCropperLabels, "image" | "selection" | "selectionRole" | "describeCrop">> {
	zoom: string;
	confirm: string;
	processing: string;
	cancel: string;
}

const DEFAULT_LABELS: CropUploadLabels = {
	zoom: defaultImageCropperLabels.zoom,
	confirm: "Crop and upload",
	processing: defaultImageCropperLabels.processing,
	cancel: "Cancel",
};

export interface CropUploadProps {
	/** Crop aspect ratio (width/height), e.g. `16/9`. */
	aspectRatio: number;
	visibility?: Visibility;
	outputFormat?: BakeOutputFormat;
	maxWidth?: number;
	quality?: number;
	minWidth?: number;
	/** Deletes this old asset after a successful upload. */
	replaces?: DevulturMedia | null;
	/** Fires with the uploaded `DevulturMedia` (persistence point). */
	onComplete?: (media: DevulturMedia) => void;
	onReject?: (reason: "too_small") => void;
	/** A failed crop or a thrown or rejected onComplete. Transfer failures appear in the upload state. */
	onError?: (error: Error) => void;
	/** Accepted types in the file picker. Default `["image/*"]`. */
	accept?: string[];
	/** Class on the cropper root, including its controls. */
	className?: string;
	/** Overrides any of the control labels (English by default). */
	labels?: Partial<CropUploadLabels>;
	/** External UI (trigger + state). Receives `pickFile`/`state`. Without this there's no way to start. */
	children?: (api: CropUploadRenderProps) => React.ReactNode;
}

/**
 * Upload with aspect-ratio crop: file picker → `<ImageCropper>` (crop + bake to WebP) →
 * `useMediaUpload` (uploads the cropped result, returns `DevulturMedia`). Batteries-included for the crop
 * phase (zoom + confirm); the trigger and state rendering are left to the consumer via `children`.
 */
export function CropUpload({
	aspectRatio,
	visibility,
	outputFormat,
	maxWidth,
	quality,
	minWidth,
	replaces,
	onComplete,
	onReject,
	onError,
	accept = ["image/*"],
	className,
	labels,
	children,
}: CropUploadProps) {
	const text = { ...defaultImageCropperLabels, ...DEFAULT_LABELS, ...labels };
	const [pendingFile, setPendingFile] = React.useState<File | null>(null);
	const inputRef = React.useRef<HTMLInputElement>(null);
	// The upload is already persisted when the hook notifies us, including on retry.
	// A failed application callback must not turn it into a retryable transfer.
	const handleComplete = React.useCallback(
		async (media: DevulturMedia) => {
			try {
				await onComplete?.(media);
			} catch (cause) {
				const error = cause instanceof Error ? cause : new Error("CropUpload onComplete failed", { cause });
				if (onError) return onError(error);
				if (typeof reportError === "function") return reportError(error);
				console.error(error);
			}
		},
		[onComplete, onError],
	);
	const { upload, state, cancel, reset } = useMediaUpload({ visibility, replaces, onComplete: handleComplete });

	const pickFile = React.useCallback(() => inputRef.current?.click(), []);
	const handleCrop = React.useCallback(
		(baked: File) => {
			setPendingFile(null);
			return upload(baked);
		},
		[upload],
	);
	const resetAll = React.useCallback(() => {
		setPendingFile(null);
		reset();
	}, [reset]);

	return (
		<div>
			<input
				ref={inputRef}
				type="file"
				accept={accept.join(",")}
				hidden
				onChange={(event) => {
					const file = event.target.files?.[0];
					if (file) setPendingFile(file);
					event.target.value = "";
				}}
			/>

			{pendingFile && (
				<ImageCropper
					src={pendingFile}
					aria-label={text.image}
					mode="frame"
					maxZoom={3}
					aspectRatio={aspectRatio}
					outputFormat={outputFormat}
					maxWidth={maxWidth}
					minWidth={minWidth}
					quality={quality}
					onCrop={handleCrop}
					onReject={onReject}
					onError={onError}
					className={className}
				>
					{(cropper) => (
						<>
							<ImageCropperViewport>
								<ImageCropperImage alt={text.image} />
								<ImageCropperSelection
									aria-label={text.selection}
									aria-roledescription={text.selectionRole}
									aria-valuetext={
										text.describeCrop && cropper.crop ? text.describeCrop(cropper.crop, "selection") : undefined
									}
								>
									<ImageCropperGrid />
								</ImageCropperSelection>
							</ImageCropperViewport>
							<div className="dv-crop-controls">
								<ImageCropperZoom aria-label={text.zoom} />
								<ImageCropperConfirm>{({ pending }) => (pending ? text.processing : text.confirm)}</ImageCropperConfirm>
								<button type="button" onClick={() => setPendingFile(null)}>
									{text.cancel}
								</button>
							</div>
						</>
					)}
				</ImageCropper>
			)}

			{children?.({ state, pickFile, pendingFile, cancel, reset: resetAll })}
		</div>
	);
}
