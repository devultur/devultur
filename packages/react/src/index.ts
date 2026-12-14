"use client";

// The framework-free parts live in @devultur/primitives; they're re-exported here so React apps import from one place.
// A component here is the same one its subpath exports (`@devultur/react/video-player`), there with its parts.
export {
	type BakeOptions,
	type BakeOutputFormat,
	bakeCroppedImage,
	type CropRect,
	computeOutputSize,
	createVideoPlayerController,
	defaultVideoPlayerLabels,
	formatTime,
	type LoadedStoryboard,
	type LoadStoryboardOptions,
	loadStoryboard,
	type PlaybackBeacon,
	type PlaybackEngine,
	parseStoryboardVtt,
	type StoryboardCue,
	storyboardCueAt,
	type UploadFileOptions,
	UploadHttpError,
	type UploadProgress,
	uploadFileWithProgress,
	type VideoPlayerController,
	type VideoPlayerLabels,
	type VideoPlayerOptions,
	type VideoPlayerState,
	type VttCue,
} from "@devultur/primitives";
export { ProgressProvider, useProgressContext } from "./context";
export type { ImageCropperProps, ImageCropperRenderProps } from "./image-cropper";
export { ImageCropper } from "./image-cropper";
export type { MediaUploadError, MediaUploadState } from "./media-upload-state";
export { VideoPlayer, type VideoPlayerProps } from "./parts/video-player";
export { TranscriptPanel, useTranscript } from "./transcript-panel";
export type {
	CaptionTrack,
	ProgressContextValue,
	ProgressProviderProps,
	QualityLevel,
	UploadZoneProps,
	UploadZoneRenderProps,
	UseProgressOptions,
	UseProgressReturn,
	VideoPlayerError,
} from "./types";
export { UploadZone } from "./upload-zone";
export { useCourseProgress } from "./use-course-progress";
export { useProgress } from "./use-progress";
export { useUpload } from "./use-upload";
export { useVideoProcessing } from "./use-video-processing";
