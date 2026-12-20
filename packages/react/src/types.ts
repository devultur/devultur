import type React from "react";
import type { CaptionTrack, QualityLevel, VideoPlayerError } from "@devultur/primitives";

export type { CaptionTrack, QualityLevel, VideoPlayerError };

export interface MediaRouterLike {
	transcode(key: string, options?: { preset?: string; callbackUrl?: string }): Promise<{ jobId: string }>;
	getTranscodeStatus(jobId: string): Promise<{ status: string; error?: string }>;
	requestCaptions(key: string, locales: string[]): Promise<{ transcriptId: string }>;
	getCaptionsStatus(transcriptId: string): Promise<{ status: string; error?: string }>;
	getMediaUrl(key: string): string;
}

/**
 * Props for the {@link UploadZone} component.
 */
export interface UploadZoneProps {
	/** Resolves the presigned upload URL and object key for the selected file. */
	onUploadUrl: (file: File) => Promise<{ url: string; key: string }>;
	/** Called once the upload finishes successfully with the stored key and file. Optional. */
	onComplete?: (result: { key: string; file: File }) => void;
	/** Called with the upload progress percentage (0-100) as it advances. Optional. */
	onProgress?: (percent: number) => void;
	/** Called when validation or the upload itself fails. Optional. */
	onError?: (error: Error) => void;
	/** Allowed MIME type patterns; files whose type does not match are rejected. Optional. */
	accept?: string[];
	/** Maximum file size in bytes; larger files are rejected. Optional. */
	maxSize?: number;
	/** Arbitrary metadata to associate with the upload. Optional. */
	metadata?: Record<string, string>;
	/** Disables interaction and drag-and-drop when true. Optional, defaults to `false`. */
	disabled?: boolean;
	/** Custom UI, or a render function receiving the current {@link UploadZoneRenderProps}. Optional. */
	children?: React.ReactNode | ((state: UploadZoneRenderProps) => React.ReactNode);
}

/**
 * State and prop getters passed to a {@link UploadZoneProps} render function.
 */
export interface UploadZoneRenderProps {
	getRootProps: () => Record<string, unknown>;
	getInputProps: () => Record<string, unknown>;
	isDragging: boolean;
	isUploading: boolean;
	progress: number;
	file: File | null;
	error: Error | null;
}

/**
 * Options for the {@link useProgress} hook.
 */
export interface UseProgressOptions {
	/** How often buffered positions are flushed to `onSave`. Optional, defaults to `"5s"`. */
	flushInterval?: "1s" | "5s" | "10s" | "30s";
}

/**
 * Value returned by the {@link useProgress} hook.
 */
export interface UseProgressReturn {
	progress: {
		lastPosition: number;
		completedAt: Date | null;
		percent: number;
	};
	isLoading: boolean;
	update: (position: number) => void;
	markComplete: () => Promise<void>;
	reset: () => Promise<void>;
}

/**
 * Props for the {@link ProgressProvider} component that wires progress persistence.
 */
export interface ProgressProviderProps {
	/** Persists the latest playback position for a video. */
	onSave: (videoId: string, position: number) => Promise<void>;
	/** Loads the stored position and completion timestamp for a video, or `null` if none. */
	onLoad: (videoId: string) => Promise<{ lastPosition: number; completedAt: Date | null } | null>;
	/** Marks a video as completed. */
	onMarkComplete: (videoId: string) => Promise<void>;
	/** Clears stored progress for a video. */
	onReset: (videoId: string) => Promise<void>;
	/** The subtree that consumes the progress context. */
	children: React.ReactNode;
}

/**
 * Progress persistence callbacks exposed through the progress context.
 */
export interface ProgressContextValue {
	save: (videoId: string, position: number) => Promise<void>;
	load: (videoId: string) => Promise<{ lastPosition: number; completedAt: Date | null } | null>;
	markComplete: (videoId: string) => Promise<void>;
	reset: (videoId: string) => Promise<void>;
}
