import { MediaType } from "./constants";

export const VIDEO_MIMES = ["video/mp4", "video/quicktime", "video/webm", "video/x-msvideo", "video/x-matroska"];

export const IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/svg+xml"];

export const FILE_MIMES = [
	"application/pdf",
	"application/zip",
	"application/gzip",
	"application/x-tar",
	"application/x-7z-compressed",
	"application/msword",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	"application/vnd.ms-excel",
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"application/vnd.ms-powerpoint",
	"application/vnd.openxmlformats-officedocument.presentationml.presentation",
	"audio/mpeg",
	"audio/mp3",
	"audio/wav",
	"audio/x-wav",
	"audio/wave",
	"audio/vnd.wave",
	"audio/mp4",
	"audio/x-m4a",
	"audio/ogg",
	"audio/webm",
	"audio/flac",
	"audio/x-flac",
	"audio/opus",
	"audio/x-matroska",
	"text/plain",
	"text/csv",
];

// Older Workers need an explicit file kind for audio and text. Preserve the original Content-Type on the wire.
export function fileUploadHint(contentType: string) {
	const essence = contentType.split(";", 1)[0].trim();
	if (/^(?:audio|text)\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(essence)) return MediaType.FILE;
	return undefined;
}

/** Classify a Worker upload before checking the selected kind's accept rules. */
export function inferUploadMediaType(contentType: string): MediaType | null {
	const type = contentType.trim().toLowerCase();
	if (type.startsWith("video/")) return MediaType.VIDEO;
	if (type.startsWith("image/")) return MediaType.IMAGE;
	if (type.startsWith("application/")) return MediaType.FILE;
	return fileUploadHint(type) ?? null;
}

export function isValidMime(mime: string, accepted: string[]): boolean {
	const normalizedMime = mime.toLowerCase().trim();

	return accepted.some((pattern) => {
		const normalizedPattern = pattern.toLowerCase().trim();

		if (normalizedPattern === normalizedMime) return true;

		if (normalizedPattern.endsWith("/*")) {
			const patternPrefix = normalizedPattern.slice(0, -1);
			return normalizedMime.startsWith(patternPrefix);
		}

		if (normalizedPattern.includes("*")) {
			const escaped = normalizedPattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
			return new RegExp(`^${escaped}$`).test(normalizedMime);
		}

		return false;
	});
}
