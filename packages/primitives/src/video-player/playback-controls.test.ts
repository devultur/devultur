// @vitest-environment jsdom
// Fullscreen, sound at volume 0, and what the browser refuses: the edges of the player's buttons.
import { mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMediaPlayback } from "./jsdom-media";
import { videoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const MARKUP = `<root><video as="video"></video><play>Play</play><mute>Mute</mute><fullscreen>Full</fullscreen></root>`;

let fullscreenElement: Element | null = null;

// jsdom has no fullscreen: entering and leaving set `document.fullscreenElement` and fire `fullscreenchange`.
function stubFullscreen() {
	fullscreenElement = null;
	Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreenElement });
	const change = (element: Element | null) => {
		fullscreenElement = element;
		document.dispatchEvent(new Event("fullscreenchange"));
		return Promise.resolve();
	};
	const requestFullscreen = vi.fn(function requestFullscreen(this: Element) {
		return change(this);
	});
	const exitFullscreen = vi.fn(() => change(null));
	Object.assign(HTMLElement.prototype, { requestFullscreen });
	Object.assign(document, { exitFullscreen });
	return { requestFullscreen, exitFullscreen };
}

beforeEach(stubMediaPlayback);

afterEach(() => {
	Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
	Reflect.deleteProperty(document, "exitFullscreen");
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

const mountPlayer = () => mount(videoPlayer, { src: SRC }, MARKUP);

describe("fullscreen", () => {
	it("enters and leaves fullscreen from its button, with the root as the fullscreen element", async () => {
		const { requestFullscreen } = stubFullscreen();
		const view = mountPlayer();
		try {
			await view.click(view.part("fullscreen") as HTMLElement);
			expect(requestFullscreen.mock.contexts).toEqual([view.root]);
			expect(view.root.hasAttribute("data-fullscreen")).toBe(true);
			expect(view.part("fullscreen")?.getAttribute("aria-label")).toBe("Exit fullscreen");

			await view.click(view.part("fullscreen") as HTMLElement);
			expect(view.root.hasAttribute("data-fullscreen")).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("goes by its own element with two players: one doesn't exit the other's fullscreen", async () => {
		const { requestFullscreen, exitFullscreen } = stubFullscreen();
		const first = mountPlayer();
		const second = mountPlayer();
		try {
			await first.api.setFullscreen(true);
			await second.api.setFullscreen(false);
			expect(exitFullscreen).not.toHaveBeenCalled();
			expect(first.state.fullscreen).toBe(true);

			await second.api.setFullscreen(true);
			expect(requestFullscreen.mock.contexts).toEqual([first.root, second.root]);
			expect([first.state.fullscreen, second.state.fullscreen]).toEqual([false, true]);
		} finally {
			first.unmount();
			second.unmount();
		}
	});

	it("reads fullscreen in its shadow root, where the page names only the host", async () => {
		const { exitFullscreen } = stubFullscreen();
		const view = mountPlayer();
		const root = view.root;
		// The markup moved into a shadow root, as a web component renders it.
		const host = document.createElement("div");
		document.body.append(host);
		const shadow = host.attachShadow({ mode: "open" });
		shadow.append(root);
		Object.defineProperty(shadow, "fullscreenElement", { get: () => fullscreenElement });
		Object.defineProperty(document, "fullscreenElement", {
			configurable: true,
			get: () => fullscreenElement && host,
		});
		try {
			await view.api.setFullscreen(true);
			expect(view.state.fullscreen).toBe(true);
			await view.api.setFullscreen(false);
			expect(exitFullscreen).toHaveBeenCalledOnce();
			expect(view.state.fullscreen).toBe(false);
		} finally {
			Reflect.deleteProperty(document, "fullscreenElement");
			view.unmount();
		}
	});

	it("puts the video in the system player where elements can't go fullscreen (iPhone Safari)", async () => {
		const view = mountPlayer();
		try {
			const video = view.part("video") as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
			video.webkitEnterFullscreen = vi.fn();
			await view.click(view.part("fullscreen") as HTMLElement);
			expect(video.webkitEnterFullscreen).toHaveBeenCalledOnce();
		} finally {
			view.unmount();
		}
	});

	it("leaves the state as it was when the browser refuses, without an unhandled rejection", async () => {
		stubFullscreen();
		Object.assign(HTMLElement.prototype, {
			requestFullscreen: () => Promise.reject(new DOMException("Not allowed", "NotAllowedError")),
		});
		const view = mountPlayer();
		try {
			await view.click(view.part("fullscreen") as HTMLElement);
			await view.settle();
			expect(view.root.hasAttribute("data-fullscreen")).toBe(false);
		} finally {
			view.unmount();
		}
	});
});

describe("sound", () => {
	it("restores the audible level when the app echoes an unmute at zero", () => {
		const view = mount(
			videoPlayer,
			{
				src: SRC,
				defaultVolume: 0.2,
				defaultMuted: true,
				onMutedChange: (muted) => view.api.setMuted(muted),
			},
			MARKUP,
		);
		try {
			view.api.setVolume(0);
			view.api.setMuted(false);
			expect(view.state).toMatchObject({ muted: false, volume: 0.2 });
		} finally {
			view.unmount();
		}
	});

	it("refuses a volume out of range, leaving the sound as it was, and stops its arrow keys at either end", async () => {
		const view = mountPlayer();
		try {
			view.api.setVolume(0.3);
			view.api.setMuted(true);
			for (const volume of [50, 1.0000000000000002, -0.1]) {
				expect(() => view.api.setVolume(volume)).toThrow(`setVolume takes a volume from 0 to 1, not ${volume}.`);
			}
			expect(view.state).toMatchObject({ volume: 0.3, muted: true });

			const press = (key: string) => view.root.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
			view.api.setVolume(0.95);
			press("ArrowUp");
			expect(view.state.volume).toBe(1);
			view.api.setVolume(0.05);
			press("ArrowDown");
			expect(view.state.volume).toBe(0);
		} finally {
			view.unmount();
		}
	});

	it("reads as muted at volume 0, and unmuting brings the last audible volume back", async () => {
		const view = mountPlayer();
		const video = view.part("video") as HTMLVideoElement;
		try {
			view.api.setVolume(0.6);
			view.api.setVolume(0);
			await view.settle();
			expect(view.part("mute")?.getAttribute("aria-label")).toBe("Unmute");
			expect(view.root.hasAttribute("data-muted")).toBe(true);

			await view.click(view.part("mute") as HTMLElement);
			await view.settle();
			expect(video.volume).toBe(0.6);
			expect(view.part("mute")?.getAttribute("aria-label")).toBe("Mute");
		} finally {
			view.unmount();
		}
	});
});

describe("fullscreen the browser refuses", () => {
	it("leaves the player as it was when F asks for it, and handles the refusal", async () => {
		const refusal = Promise.reject(new DOMException("Not allowed in this frame", "NotAllowedError"));
		// Whoever handles the refusal passes a rejection handler to `then` (`catch` does too).
		let isHandled = false;
		const then = refusal.then.bind(refusal);
		// biome-ignore lint/suspicious/noThenProperty: it wraps the promise's own then, to see a handler come
		refusal.then = ((onFulfilled, onRejected) => {
			if (onRejected) isHandled = true;
			return then(onFulfilled, onRejected);
		}) as typeof refusal.then;
		stubFullscreen();
		// A plain function: a mock would handle the promise it returns itself.
		Object.assign(HTMLElement.prototype, { requestFullscreen: () => refusal });
		const view = mountPlayer();
		try {
			view.root.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true, cancelable: true }));
			await view.settle();
			expect(isHandled).toBe(true);
			expect(view.root.hasAttribute("data-fullscreen")).toBe(false);
		} finally {
			then(undefined, () => {});
			view.unmount();
		}
	});
});

describe("a play the browser refuses", () => {
	it("leaves the player paused, without an unhandled rejection", async () => {
		HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("Autoplay", "NotAllowedError"));
		const view = mountPlayer();
		try {
			await view.click(view.part("play") as HTMLElement);
			await view.settle();
			expect(view.state.playing).toBe(false);
			expect(view.part("play")?.getAttribute("aria-label")).toBe("Play");
		} finally {
			view.unmount();
		}
	});
});

describe("what a controller or an agent sends", () => {
	it("refuses a mute or fullscreen that isn't true or false", () => {
		const view = mountPlayer();
		try {
			expect(() => view.api.setMuted("false" as never)).toThrow("setMuted must be true or false.");
			expect(() => view.api.setFullscreen("false" as never)).toThrow("setFullscreen must be true or false.");
			expect(view.state.muted).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("keeps the speed picked through a reload, which resets the element to its default", () => {
		const view = mountPlayer();
		try {
			view.api.setPlaybackRate(1.5);
			const video = view.part("video") as HTMLVideoElement;
			expect([video.playbackRate, video.defaultPlaybackRate]).toEqual([1.5, 1.5]);
		} finally {
			view.unmount();
		}
	});
});

describe("the element", () => {
	it("gives a live stream no length", () => {
		const view = mountPlayer();
		try {
			const video = view.part("video") as HTMLVideoElement;
			Object.defineProperty(video, "duration", { configurable: true, value: Number.POSITIVE_INFINITY });
			video.dispatchEvent(new Event("durationchange"));
			expect(view.state.duration).toBe(0);
		} finally {
			view.unmount();
		}
	});

	it("keeps the source of an element that took another's place before the other let go", () => {
		const view = mountPlayer();
		try {
			const [first, second] = [document.createElement("video"), document.createElement("video")];
			const releaseFirst = view.api.internal.attachVideo(first);
			view.api.internal.attachVideo(second);
			releaseFirst();
			expect(second.getAttribute("src")).toBe(SRC);
		} finally {
			view.unmount();
		}
	});
});
