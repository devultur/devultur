// For tests: jsdom has no media playback. play() and pause() fire the events a browser would, load() does nothing,
// and `loadMetadata` gives a video its duration.
const paused = new WeakMap<HTMLMediaElement, boolean>();
const durations = new WeakMap<HTMLMediaElement, number>();

/** Call in `beforeEach`. */
export function stubMediaPlayback(): void {
	// As in a browser: `play` fires only from paused, `pause` only from playing.
	HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
		const wasPaused = paused.get(this) ?? true;
		paused.set(this, false);
		if (wasPaused) this.dispatchEvent(new Event("play"));
		return Promise.resolve();
	};
	HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
		const wasPaused = paused.get(this) ?? true;
		paused.set(this, true);
		if (!wasPaused) this.dispatchEvent(new Event("pause"));
	};
	HTMLMediaElement.prototype.load = () => {};
	Object.defineProperty(HTMLMediaElement.prototype, "paused", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return paused.get(this) ?? true;
		},
	});
	Object.defineProperty(HTMLMediaElement.prototype, "duration", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return durations.get(this) ?? Number.NaN;
		},
	});
}

export function loadMetadata(video: HTMLVideoElement, duration: number): void {
	durations.set(video, duration);
	video.dispatchEvent(new Event("loadedmetadata"));
	video.dispatchEvent(new Event("durationchange"));
}
