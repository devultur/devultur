"use client";

// The framework-free parts live in @devultur/primitives; they're re-exported here so React apps import from one place.
// A component here is the same one its subpath exports (`@devultur/react/video-player`), there with its parts.
export {
	type BakeOptions,
	type BakeOutputFormat,
	bakeCroppedImage,
	type CaptionAccess,
	type CropRect,
	computeOutputSize,
	createImageCropperConfirmController,
	createTranscriptController,
	createUploadZoneController,
	createVideoPlayerController,
	defaultImageCropperLabels,
	defaultTranscriptLabels,
	defaultUploadZoneLabels,
	defaultVideoPlayerLabels,
	fetchCaptionCues,
	formatTime,
	type ImageCropperConfirmController,
	type ImageCropperConfirmOptions,
	type ImageCropperConfirmState,
	type ImageCropperLabels,
	type ImageCropperRejectReason,
	type LoadedStoryboard,
	type LoadStoryboardOptions,
	loadStoryboard,
	type PlaybackBeacon,
	type PlaybackEngine,
	parseStoryboardVtt,
	type StoryboardCue,
	storyboardCueAt,
	type TranscriptController,
	type TranscriptLabels,
	type TranscriptOptions,
	type TranscriptState,
	type UploadFileOptions,
	UploadHttpError,
	type UploadProgress,
	type UploadStatus,
	type UploadTarget,
	type UploadZoneController,
	type UploadZoneLabels,
	type UploadZoneOptions,
	type UploadZoneState,
	type UploadZoneUpload,
	uploadFileWithProgress,
	type VideoPlayerController,
	type VideoPlayerLabels,
	type VideoPlayerOptions,
	type VideoPlayerState,
	type VttCue,
} from "@devultur/primitives";
export { ProgressProvider, useProgressContext } from "./context";
export type { MediaUploadError, MediaUploadState } from "./media-upload-state";
export {
	createImageCropperController,
	type ImageCrop,
	ImageCropper,
	type ImageCropperController,
	type ImageCropperOptions,
	type ImageCropperProps,
	type ImageCropperState,
} from "./parts/image-cropper";
export { Transcript, type TranscriptProps } from "./parts/transcript";
export { UploadZone, type UploadZoneProps } from "./parts/upload-zone";
export { VideoPlayer, type VideoPlayerProps } from "./parts/video-player";
export type {
	CaptionTrack,
	MediaRouterLike,
	ProgressContextValue,
	ProgressProviderProps,
	QualityLevel,
	UseProgressOptions,
	UseProgressReturn,
	VideoPlayerError,
} from "./types";
export { useCourseProgress } from "./use-course-progress";
export { useProgress } from "./use-progress";
export { useVideoProcessing } from "./use-video-processing";
