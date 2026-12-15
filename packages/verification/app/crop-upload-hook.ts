import type { CropUploadProps } from "../../convex/src/crop-upload";

// Only the upload hook is substituted. Keep the File the component actually hands over.
export function useMediaUpload({ onComplete }: CropUploadProps) {
	return {
		state: { phase: "idle" },
		cancel() {},
		reset() {},
		async upload(file: File) {
			window.cropFiles.push(file);
			const media = {
				id: "fixture",
				key: file.name,
				kind: "image",
				visibility: "private",
				filename: file.name,
			} as const;
			onComplete?.(media);
			return media;
		},
	};
}
