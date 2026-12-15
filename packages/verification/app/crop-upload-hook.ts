// Only the upload hook is substituted. Keep the File the component actually hands over.
export function useMediaUpload() {
	return {
		state: { phase: "idle" },
		cancel() {},
		reset() {},
		async upload(file: File) {
			window.cropFiles.push(file);
			return null;
		},
	};
}
