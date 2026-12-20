// Only the manifest and the selected level are simulated. The bridge and source adapter run unchanged.
export default class Manifest {
	static isSupported = () => true;
	static Events = { MANIFEST_PARSED: "ready", LEVEL_SWITCHED: "switch", ERROR: "error" };
	levels = [
		{ height: 360, width: 640, bitrate: 400000 },
		{ height: 720, width: 1280, bitrate: 800000 },
	];
	manualLevel = -1;
	switches = 0;
	get currentLevel() {
		// The player still consumes the buffered first rendition after a manual selection.
		return 0;
	}
	set currentLevel(level: number) {
		this.manualLevel = level;
		this.switches++;
	}
	get autoLevelEnabled() {
		return this.manualLevel === -1;
	}
	ready?: () => void;
	error?: (event: string, data: unknown) => void;
	refusePlaylist() {
		this.error?.("error", { fatal: true, details: "manifestLoadError", response: { code: 401 } });
	}
	on(event: string, listener: () => void) {
		if (event === "error") this.error = listener;
		if (event === "ready") this.ready = listener;
	}
	loadSource() {
		window.manifest = this;
		this.ready?.();
	}
	attachMedia() {}
	off() {}
	destroy() {}
}
