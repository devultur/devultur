import type React from "react";
import type { CaptionTrack, QualityLevel, VideoPlayerError } from "@devultur/primitives";

export type { CaptionTrack, QualityLevel, VideoPlayerError };

export interface MediaRouterLike {
	transcode(key: string, options?: { preset?: string; callbackUrl?: string }): Promise<{ jobId: string }>;
	getTranscodeStatus(jobId: string): Promise<{ status: string; error?: string }>;
	requestCaptions(key: string, locales: string[]): Promise<{ transcriptId: string }>;
	getCaptionsStatus(transcriptId: string): Promise<{ status: string; error?: string }>;
	/** The delivery URL of a key, such as `private/video/{id}/hls/playlist.m3u8`. */
	getMediaUrl(key: string): string;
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
