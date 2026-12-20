// @vitest-environment jsdom
// Captions, menus, keyboard shortcuts, idle controls and the video's click.
import { checkServer, mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMetadata, stubMediaPlayback } from "./jsdom-media";
import { shortcutFor } from "./shortcuts";
import { IDLE_TIMEOUT_MS, type VideoPlayerOptions, videoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const CAPTIONS = [
	{ locale: "es", label: "Español", src: "https://cdn.example.com/es.vtt" },
	{ locale: "en", label: "English", src: "https://cdn.example.com/en.vtt?v=2" },
];
const VTT =
	"WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Ana>Hola <i>mundo</i>\n\n00:00:05.000 --> 00:00:07.000\nAdiós\n";
const MARKUP = `<root><video as="video"></video><caption text></caption><controls><play>Play</play><quality-menu></quality-menu><speed-menu></speed-menu><captions-menu></captions-menu></controls></root>`;

beforeEach(stubMediaPlayback);

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

function mountPlayer(options: VideoPlayerOptions = {}) {
	const view = mount(videoPlayer, { src: SRC, captions: CAPTIONS, ...options }, MARKUP);
	const video = view.part("video") as HTMLVideoElement;
	loadMetadata(video, 120);
	return { view, video };
}

function stubVttFetch() {
	const requests: Array<{ url: string; headers: HeadersInit | undefined }> = [];
	vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
		requests.push({ url, headers: init?.headers });
		return new Response(VTT, { status: 200 });
	});
	return requests;
}

function timeTo(video: HTMLVideoElement, seconds: number) {
	video.currentTime = seconds;
	video.dispatchEvent(new Event("timeupdate"));
}

describe("captions", () => {
	it("loads a track's file when chosen, with the token in the URL and the session secret in a header", async () => {
		const requests = stubVttFetch();
		const { view } = mountPlayer({ token: "viewer-token", sessionSecret: "session-secret" });
		try {
			view.api.setCaption("en");
			await view.settle();

			expect(requests).toEqual([
				{
					url: "https://cdn.example.com/en.vtt?v=2&token=viewer-token",
					headers: { "X-Devultur-Session": "session-secret" },
				},
			]);
			expect(view.state.caption).toBe("en");
			expect(view.state.cues).toHaveLength(2);
		} finally {
			view.unmount();
		}
	});

	it("shows the cue at the current time as plain text, and nothing between cues", async () => {
		stubVttFetch();
		const { view, video } = mountPlayer({ defaultCaption: "es" });
		try {
			await view.settle();
			timeTo(video, 2);
			expect(view.part("caption")?.textContent).toBe("Hola mundo");
			expect(view.root.hasAttribute("data-captions")).toBe(true);

			timeTo(video, 4.5);
			expect(view.part("caption")?.isConnected).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("refuses a locale it doesn't offer, naming the ones it does", () => {
		const { view } = mountPlayer();
		try {
			expect(() => view.api.setCaption("fr")).toThrow(
				'No captions "fr". Captions: es (Español), en (English); null hides them.',
			);
		} finally {
			view.unmount();
		}
	});

	it("toggles between hidden and the default track, and fetches each file once", async () => {
		const requests = stubVttFetch();
		const { view } = mountPlayer({ defaultCaption: "en" });
		try {
			view.api.toggleCaptions();
			expect(view.state.caption).toBeNull();
			view.api.toggleCaptions();
			await view.settle();
			expect(view.state.caption).toBe("en");
			expect(requests).toHaveLength(1);
		} finally {
			view.unmount();
		}
	});
});

describe("menus", () => {
	it("shows the quality menu only with more than one rendition, and captions only with tracks", () => {
		const html = checkServer(videoPlayer, { src: SRC }, MARKUP);
		expect(html).toContain('data-slot="video-player-speed-menu"');
		expect(html).not.toContain('data-slot="video-player-quality-menu"');
		expect(html).not.toContain('data-slot="video-player-captions-menu"');

		const withCaptions = checkServer(videoPlayer, { src: SRC, captions: CAPTIONS }, MARKUP);
		expect(withCaptions).toContain('data-slot="video-player-captions-menu"');
	});

	it("offers the speeds it was given", () => {
		const { view, video } = mountPlayer({ playbackRates: [1, 1.5, 3] });
		try {
			view.api.setPlaybackRate(3);
			expect(video.playbackRate).toBe(3);
			expect(() => view.api.setPlaybackRate(2)).toThrow("No speed 2. Speeds: 1, 1.5, 3.");
		} finally {
			view.unmount();
		}
	});
});

describe("keyboard and pointer", () => {
	it("plays with Space, seeks with the arrows and mutes with M while the player has focus", async () => {
		const { view, video } = mountPlayer();
		try {
			view.root.focus();
			await view.keys("Space");
			expect(view.state.playing).toBe(true);

			await view.keys("ArrowRight");
			expect(video.currentTime).toBe(10);
			await view.keys("ArrowLeft");
			await view.keys("ArrowLeft");
			expect(video.currentTime).toBe(0);

			await view.keys("m");
			video.dispatchEvent(new Event("volumechange"));
			expect(view.state.muted).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("leaves a focused control its own keys", () => {
		const keydown = (target: Element, key: string) => {
			const event = new KeyboardEvent("keydown", { key, bubbles: true });
			Object.defineProperty(event, "target", { value: target });
			return shortcutFor(event);
		};
		const slider = Object.assign(document.createElement("input"), { type: "range" });
		const button = document.createElement("button");
		const item = document.createElement("div");
		item.setAttribute("role", "menuitemradio");

		const field = Object.assign(document.createElement("input"), { type: "text" });

		expect(keydown(slider, "ArrowRight")).toBeNull();
		expect(keydown(slider, "End")).toBeNull();
		expect(keydown(item, "ArrowDown")).toBeNull();
		expect(keydown(item, "m")).toBeNull();
		expect(keydown(button, " ")).toBeNull();
		expect(keydown(field, "m")).toBeNull();
		expect(keydown(button, "ArrowRight")).toEqual({ action: "seekBy", seconds: 10 });

		// In a frame, whose elements are its own window's.
		const frame = document.createElement("iframe");
		document.body.append(frame);
		const framedButton = (frame.contentDocument as Document).createElement("button");
		expect(framedButton instanceof Element).toBe(false);
		expect(keydown(framedButton, " ")).toBeNull();
		expect(keydown(framedButton, "m")).toEqual({ action: "toggleMuted" });
		frame.remove();
	});

	it("keeps the player's other keys working on a focused slider, as after a drag on the seek bar", () => {
		const slider = Object.assign(document.createElement("input"), { type: "range" });
		const keydown = (key: string) => {
			const event = new KeyboardEvent("keydown", { key, bubbles: true });
			Object.defineProperty(event, "target", { value: slider });
			return shortcutFor(event);
		};

		expect(keydown(" ")).toEqual({ action: "togglePlay" });
		expect(keydown("m")).toEqual({ action: "toggleMuted" });
		expect(keydown("f")).toEqual({ action: "toggleFullscreen" });
	});

	it("leaves keys alone while an input method composes text", () => {
		expect(shortcutFor(new KeyboardEvent("keydown", { key: "k", isComposing: true }))).toBeNull();
	});

	it("acts once on a held toggle key, whose repeats never scroll the page, and keeps seeking on a held arrow", async () => {
		const { view, video } = mountPlayer();
		try {
			const press = (key: string, repeat: boolean) => {
				const event = new KeyboardEvent("keydown", { key, repeat, bubbles: true, cancelable: true });
				view.root.dispatchEvent(event);
				return event;
			};
			press(" ", false);
			const held = press(" ", true);
			await view.settle();
			expect(view.state.playing).toBe(true);
			expect(held.defaultPrevented).toBe(true);

			press("ArrowRight", false);
			press("ArrowRight", true);
			expect(video.currentTime).toBe(20);
		} finally {
			view.unmount();
		}
	});

	it("plays and pauses with a click on the video", async () => {
		const { view, video } = mountPlayer();
		try {
			await view.click(video);
			expect(view.state.playing).toBe(true);
			await view.click(video);
			expect(view.state.playing).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("goes idle while playing with nothing moving, and wakes when the pointer moves", async () => {
		vi.useFakeTimers();
		const { view } = mountPlayer();
		try {
			await view.api.play();
			vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
			expect(view.state.idle).toBe(true);
			expect(view.root.hasAttribute("data-idle")).toBe(true);

			view.root.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
			expect(view.state.idle).toBe(false);

			view.api.pause();
			vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
			expect(view.state.idle).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("hides the controls at once when a mouse leaves, but not when a finger lifts after a tap", async () => {
		const { view } = mountPlayer();
		const leave = (pointerType: string) => view.root.dispatchEvent(new PointerEvent("pointerleave", { pointerType }));
		try {
			await view.api.play();
			leave("touch");
			expect(view.state.idle).toBe(false);

			leave("mouse");
			expect(view.state.idle).toBe(true);
		} finally {
			view.unmount();
		}
	});
});
