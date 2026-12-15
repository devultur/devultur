// @vitest-environment jsdom
// A player rendered into a frame (a preview, an email builder): its document, window and elements aren't the page's.

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	VideoPlayer,
	VideoPlayerControls,
	VideoPlayerFullscreen,
	VideoPlayerMute,
	VideoPlayerVideo,
} from "./video-player";

let frameDocument: Document;
let frameWindow: Window & typeof globalThis;
let fullscreenElement: Element | null = null;

beforeEach(() => {
	const frame = document.createElement("iframe");
	document.body.append(frame);
	frameDocument = frame.contentDocument as Document;
	frameWindow = frame.contentWindow as Window & typeof globalThis;
	frameWindow.HTMLMediaElement.prototype.load = () => {};
	// jsdom has no fullscreen. The page around the frame reports the frame as its fullscreen element, as in a browser.
	fullscreenElement = null;
	const change = (element: Element | null) => {
		fullscreenElement = element;
		frameDocument.dispatchEvent(new Event("fullscreenchange"));
		document.dispatchEvent(new Event("fullscreenchange"));
		return Promise.resolve();
	};
	Object.defineProperty(frameDocument, "fullscreenElement", { configurable: true, get: () => fullscreenElement });
	Object.defineProperty(document, "fullscreenElement", {
		configurable: true,
		get: () => fullscreenElement && frame,
	});
	Object.assign(frameDocument, { exitFullscreen: () => change(null) });
	Object.assign(frameWindow.HTMLElement.prototype, {
		requestFullscreen(this: Element) {
			return change(this);
		},
	});
});

afterEach(() => {
	cleanup();
	Reflect.deleteProperty(document, "fullscreenElement");
	document.body.innerHTML = "";
});

const renderInFrame = () => {
	render(
		<VideoPlayer src="https://cdn.example.com/clip.mp4" aria-label="Lesson">
			<VideoPlayerVideo />
			<VideoPlayerControls>
				<VideoPlayerMute />
				<VideoPlayerFullscreen />
			</VideoPlayerControls>
		</VideoPlayer>,
		{ container: frameDocument.body },
	);
	const part = (slot: string) => frameDocument.querySelector(`[data-slot="video-player${slot}"]`) as HTMLElement;
	return { root: part(""), mute: part("-mute"), fullscreen: part("-fullscreen"), video: part("-video") };
};

it("enters and leaves fullscreen in its own document", async () => {
	const { root, fullscreen } = renderInFrame();
	await act(async () => fullscreen.click());
	expect(fullscreenElement).toBe(root);
	expect(root.hasAttribute("data-fullscreen")).toBe(true);
	expect(fullscreen.getAttribute("aria-label")).toBe("Exit fullscreen");

	await act(async () => fullscreen.click());
	expect(fullscreenElement).toBeNull();
	expect(root.hasAttribute("data-fullscreen")).toBe(false);
});

it("leaves Space to the focused button", async () => {
	const { mute, video } = renderInFrame();
	const play = vi.fn(() => Promise.resolve());
	(video as HTMLVideoElement).play = play;
	const space = new frameWindow.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
	await act(async () => mute.dispatchEvent(space));
	expect(space.defaultPrevented).toBe(false);
	expect(play).not.toHaveBeenCalled();
});
