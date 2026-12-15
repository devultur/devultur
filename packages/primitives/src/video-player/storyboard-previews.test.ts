// @vitest-environment jsdom
// The storyboard over time: loads the player outlives, sheets that fail or live elsewhere, and odd sprite names.
import { mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadMetadata, stubMediaPlayback } from "./jsdom-media";
import { type VideoPlayerOptions, videoPlayer } from "./video-player";

const SRC = "https://cdn.example.com/v1/media/public/video/v1/clip.mp4";
const STORYBOARD = "https://cdn.example.com/v1/media/public/video/v1/storyboard.vtt";
const MARKUP = `<root><video as="video"></video><seek><seek-preview text></seek-preview></seek></root>`;
const storyboardWith = (...sprites: string[]) =>
	[
		"WEBVTT",
		"",
		...sprites.flatMap((sprite, index) => [
			`00:00:${String(index * 10).padStart(2, "0")}.000 --> 00:00:${String(index * 10 + 10).padStart(2, "0")}.000`,
			`${sprite}#xywh=0,0,160,90`,
			"",
		]),
	].join("\n");

// Each request waits until the test answers it.
function stubSlowFetch() {
	const pending = new Map<string, (response: Response) => void>();
	const requests: Array<{ url: string; headers?: HeadersInit }> = [];
	vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
		requests.push({ url, headers: init?.headers });
		return new Promise<Response>((resolve) => pending.set(url, resolve));
	});
	const answer = (url: string, response: Response) => pending.get(url)?.(response);
	return { requests, answer };
}

// jsdom has no blob URLs: each made one is numbered, and the test sees which were freed.
function stubBlobUrls() {
	const jsdomUrl = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
	let made = 0;
	const revoked: string[] = [];
	Object.assign(URL, {
		createObjectURL: () => `blob:sheet-${++made}`,
		revokeObjectURL: (url: string) => revoked.push(url),
	});
	return { revoked, restore: () => Object.assign(URL, jsdomUrl) };
}

function mountPlayer(options: VideoPlayerOptions) {
	const view = mount(videoPlayer, { src: SRC, ...options }, MARKUP);
	const seek = view.part("seek") as HTMLElement;
	seek.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 20 });
	loadMetadata(view.part("video") as HTMLVideoElement, 20);
	const pointAt = (clientX: number) => seek.dispatchEvent(new MouseEvent("pointermove", { clientX, bubbles: true }));
	return { view, pointAt };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(stubMediaPlayback);

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

describe("storyboard loads", () => {
	it("frees the sheets of a load that finishes after the player went away", async () => {
		const blobs = stubBlobUrls();
		const { answer } = stubSlowFetch();
		try {
			const { view } = mountPlayer({ storyboard: STORYBOARD, sessionSecret: "secret" });
			view.unmount();
			answer(STORYBOARD, new Response(storyboardWith("sprite-0.jpg")));
			await tick();
			answer("https://cdn.example.com/v1/media/public/video/v1/sprite-0.jpg", new Response(new Blob(["jpg"])));
			await tick();
			await tick();

			expect(blobs.revoked).toEqual(["blob:sheet-1"]);
		} finally {
			blobs.restore();
		}
	});

	it("frees the sheets that arrive after another sheet failed, and previews nothing", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const blobs = stubBlobUrls();
		const { answer } = stubSlowFetch();
		const sheet = (name: string) => `https://cdn.example.com/v1/media/public/video/v1/${name}`;
		try {
			const { view, pointAt } = mountPlayer({ storyboard: STORYBOARD, sessionSecret: "secret" });
			answer(STORYBOARD, new Response(storyboardWith("sprite-0.jpg", "sprite-1.jpg")));
			await tick();
			answer(sheet("sprite-0.jpg"), new Response("", { status: 404 }));
			await tick();
			answer(sheet("sprite-1.jpg"), new Response(new Blob(["jpg"])));
			await tick();
			await tick();

			expect(blobs.revoked).toEqual(["blob:sheet-1"]);
			pointAt(150);
			expect(view.state.preview).toBeNull();
			view.unmount();
		} finally {
			blobs.restore();
		}
	});

	it("sends the session secret only to the storyboard's origin, and leaves a sheet elsewhere as it is", async () => {
		const blobs = stubBlobUrls();
		const { requests, answer } = stubSlowFetch();
		try {
			const { view, pointAt } = mountPlayer({ storyboard: STORYBOARD, sessionSecret: "secret" });
			answer(STORYBOARD, new Response(storyboardWith("https://sprites.elsewhere.example/sheet.jpg")));
			await tick();
			await tick();

			expect(requests.map((request) => request.url)).toEqual([STORYBOARD]);
			pointAt(50);
			expect(view.part("seek-preview")?.style.getPropertyValue("--dvltr-preview-image")).toBe(
				'url("https://sprites.elsewhere.example/sheet.jpg")',
			);
			view.unmount();
		} finally {
			blobs.restore();
		}
	});

	it("keeps a quote in a sprite's name inside its url(), encoded", async () => {
		const { answer } = stubSlowFetch();
		const { view, pointAt } = mountPlayer({ storyboard: STORYBOARD });
		try {
			answer(STORYBOARD, new Response(storyboardWith('sprite") red;x.jpg')));
			await tick();
			pointAt(50);
			expect(view.part("seek-preview")?.style.getPropertyValue("--dvltr-preview-image")).toBe(
				'url("https://cdn.example.com/v1/media/public/video/v1/sprite%22)%20red;x.jpg")',
			);
		} finally {
			view.unmount();
		}
	});

	it("marks the preview with its own player's start, which a player nested in one yet to start reads", async () => {
		const { answer } = stubSlowFetch();
		const { view, pointAt } = mountPlayer({ storyboard: STORYBOARD });
		try {
			answer(STORYBOARD, new Response(storyboardWith("sprite.jpg")));
			await tick();
			pointAt(50);
			expect(view.part("seek-preview")?.hasAttribute("data-started")).toBe(false);

			view.part("video")?.dispatchEvent(new Event("play"));
			pointAt(60);
			expect(view.state.started).toBe(true);
			expect(view.part("seek-preview")?.hasAttribute("data-started")).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("previews nothing on a live stream, whose duration never ends", async () => {
		const { answer } = stubSlowFetch();
		const { view, pointAt } = mountPlayer({ storyboard: STORYBOARD });
		try {
			answer(STORYBOARD, new Response(storyboardWith("sprite-0.jpg")));
			await tick();
			loadMetadata(view.part("video") as HTMLVideoElement, Number.POSITIVE_INFINITY);
			pointAt(0);
			pointAt(100);
			expect(view.state.preview).toBeNull();
		} finally {
			view.unmount();
		}
	});
});
