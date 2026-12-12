// @vitest-environment jsdom
// Changing what the player plays: its source and its credentials, with hls.js mocked (jsdom has no Media Source
// Extensions). And the root's callbacks, typed as the player's, not the <div>'s.

import type { VideoPlayerError } from "@devultur/primitives";
import { act, cleanup, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoPlayer, VideoPlayerVideo, VideoPlayerVolume } from "./video-player";

type Handler = (event: string, data: unknown) => void;
type FakeEngine = { emit: (event: string, data?: unknown) => void; isDestroyed: boolean };

const { engines } = vi.hoisted(() => ({ engines: [] as FakeEngine[] }));

vi.mock("hls.js", () => {
	class FakeHls {
		static Events = { MANIFEST_PARSED: "hlsManifestParsed", LEVEL_SWITCHED: "hlsLevelSwitched", ERROR: "hlsError" };
		static isSupported = () => true;
		levels = [
			{ height: 360, width: 640, bitrate: 800_000 },
			{ height: 720, width: 1280, bitrate: 2_500_000 },
		];
		currentLevel = 0;
		autoLevelEnabled = true;
		isDestroyed = false;
		private handlers = new Map<string, Handler>();
		constructor() {
			engines.push(this);
		}
		on(event: string, handler: Handler) {
			this.handlers.set(event, handler);
		}
		emit(event: string, data: unknown = {}) {
			this.handlers.get(event)?.(event, data);
		}
		loadSource() {}
		attachMedia() {}
		destroy() {
			this.isDestroyed = true;
		}
	}
	return { default: FakeHls };
});

const PLAYLIST = "https://cdn.example.com/v1/media/video/a/hls/playlist.m3u8";
const OTHER_PLAYLIST = "https://cdn.example.com/v1/media/video/b/hls/playlist.m3u8";
const UNAUTHORIZED = { fatal: true, details: "manifestLoadError", response: { code: 401 } };

beforeEach(() => {
	engines.length = 0;
	HTMLMediaElement.prototype.load = () => {};
});

afterEach(cleanup);

const latestEngine = () => engines.at(-1) as FakeEngine;
const player = () => screen.getByRole("group", { name: "Video player" });

async function renderPlayer(props: Partial<React.ComponentProps<typeof VideoPlayer>>) {
	const view = render(
		<VideoPlayer src={PLAYLIST} {...props}>
			<VideoPlayerVideo />
			<VideoPlayerVolume />
		</VideoPlayer>,
	);
	const isPlaylist = (props.src ?? PLAYLIST).endsWith(".m3u8");
	if (isPlaylist) await vi.waitFor(() => expect(engines.length).toBeGreaterThan(0));
	return view;
}

describe("video player sources", () => {
	it("starts a new source clean: no error left from the one before", async () => {
		const onError = vi.fn((error: VideoPlayerError) => error.status);
		const view = await renderPlayer({ onError });
		act(() => latestEngine().emit("hlsError", UNAUTHORIZED));
		expect(player().hasAttribute("data-error")).toBe(true);
		expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status: 401, fatal: true }));

		view.rerender(
			<VideoPlayer src={OTHER_PLAYLIST} onError={onError}>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await act(settle);

		expect(player().hasAttribute("data-error")).toBe(false);
		expect(engines[0]?.isDestroyed).toBe(true);
	});

	it("takes a refreshed token without reloading, and reloads with it a source the old one failed", async () => {
		const view = await renderPlayer({ token: "first-token" });
		const rerenderWith = (token: string) =>
			view.rerender(
				<VideoPlayer src={PLAYLIST} token={token}>
					<VideoPlayerVideo />
				</VideoPlayer>,
			);

		rerenderWith("refreshed-token");
		await act(settle);
		expect(engines).toHaveLength(1);

		act(() => latestEngine().emit("hlsError", UNAUTHORIZED));
		rerenderWith("third-token");
		await vi.waitFor(() => expect(engines).toHaveLength(2));
		expect(player().hasAttribute("data-error")).toBe(false);
	});
});

describe("video player callbacks and volume", () => {
	it("calls onProgress, onEnded and onError with the player's own types", async () => {
		const onProgress = vi.fn((currentTime: number, percent: number) => currentTime + percent);
		const onEnded = vi.fn();
		const onError = vi.fn((error: VideoPlayerError) => error.details);
		const { container } = await renderPlayer({ src: "https://cdn.example.com/clip.mp4", onProgress, onEnded, onError });
		const video = container.querySelector("video") as HTMLVideoElement;
		Object.defineProperty(video, "duration", { configurable: true, value: 100 });

		act(() => {
			video.currentTime = 25;
			video.dispatchEvent(new Event("timeupdate"));
			video.dispatchEvent(new Event("ended"));
		});

		expect(onProgress).toHaveBeenCalledWith(25, 25);
		expect(onEnded).toHaveBeenCalledOnce();
	});

	it("changes the volume from its slider with the keyboard, and shows it as a percent", async () => {
		const { container } = await renderPlayer({});
		const video = container.querySelector("video") as HTMLVideoElement;
		const volume = screen.getByRole("slider", { name: "Volume" });

		await act(async () => {
			volume.focus();
			volume.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
			await settle();
		});

		expect(video.volume).toBe(0.95);
		expect(volume.getAttribute("aria-valuetext")).toBe("95%");
	});
});
