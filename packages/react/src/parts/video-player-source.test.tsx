// @vitest-environment jsdom
// Changing what the player plays: its source and its credentials, with hls.js mocked (jsdom has no Media Source
// Extensions). And the root's callbacks, typed as the player's, not the <div>'s.

import type { VideoPlayerError, VideoPlayerState } from "@devultur/primitives";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import {
	createVideoPlayerController,
	VideoPlayer,
	VideoPlayerBigPlay,
	VideoPlayerQualityMenu,
	VideoPlayerVideo,
	VideoPlayerVolume,
} from "./video-player";

type Handler = (event: string, data: unknown) => void;
type FakeEngine = { emit: (event: string, data?: unknown) => void; isDestroyed: boolean; currentLevel: number };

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
		private handlers = new Map<string, Set<Handler>>();
		constructor() {
			engines.push(this);
		}
		on(event: string, handler: Handler) {
			this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(handler));
		}
		off(event: string, handler: Handler) {
			this.handlers.get(event)?.delete(handler);
		}
		emit(event: string, data: unknown = {}) {
			for (const handler of this.handlers.get(event) ?? []) handler(event, data);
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
	// jsdom has no scrolling: menus scroll their highlighted item into view.
	Element.prototype.scrollIntoView = () => {};
});

afterEach(cleanup);

const latestEngine = () => engines.at(-1) as FakeEngine;
const player = () => screen.getByRole("group", { name: "Video player" });

async function renderPlayer(props: Partial<React.ComponentProps<typeof VideoPlayer>>) {
	const view = render(
		<VideoPlayer src={PLAYLIST} {...props}>
			<VideoPlayerVideo />
			<VideoPlayerVolume />
			<VideoPlayerQualityMenu />
		</VideoPlayer>,
	);
	const isPlaylist = (props.src ?? PLAYLIST).endsWith(".m3u8");
	if (isPlaylist) await vi.waitFor(() => expect(engines.length).toBeGreaterThan(0));
	return view;
}

describe("video player sources", () => {
	it("starts a new source clean: no time, length, renditions or error left from the one before", async () => {
		const onError = vi.fn((error: VideoPlayerError) => error.status);
		const states: VideoPlayerState[] = [];
		const className = (state: VideoPlayerState) => {
			states.push(state);
			return "player";
		};
		const view = await renderPlayer({ onError, className });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		Object.defineProperty(video, "duration", { configurable: true, value: 120 });
		act(() => {
			latestEngine().emit("hlsManifestParsed");
			video.dispatchEvent(new Event("durationchange"));
			latestEngine().emit("hlsError", UNAUTHORIZED);
		});
		expect(states.at(-1)).toMatchObject({ duration: 120, playbackError: { status: 401 } });
		expect(states.at(-1)?.qualities).toHaveLength(2);
		expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status: 401, fatal: true }));

		view.rerender(
			<VideoPlayer src={OTHER_PLAYLIST} onError={onError} className={className}>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await act(settle);

		expect(states.at(-1)).toMatchObject({
			duration: 0,
			currentTime: 0,
			playbackError: null,
			qualities: [],
			quality: -1,
		});
		expect(player().hasAttribute("data-error")).toBe(false);
		expect(engines[0]?.isDestroyed).toBe(true);
	});

	it("lets an agent act while a playback error stays, which isn't its action's", async () => {
		const agent = createAgent();
		await renderPlayer({});
		act(() => latestEngine().emit("hlsError", UNAUTHORIZED));
		expect(player().hasAttribute("data-error")).toBe(true);

		let result: Awaited<ReturnType<typeof agent.act>> | undefined;
		await act(async () => {
			result = await agent.act({
				steps: [
					{ ref: "Video player", action: "setPlaybackRate", args: [2] },
					{ ref: "Video player", action: "setMuted", args: [true] },
				],
			});
		});
		expect(result).toMatchObject({ ok: true });
		expect(player().hasAttribute("data-muted")).toBe(true);
	});

	it("takes a refreshed token without reloading, even after a refusal hls.js retries itself", async () => {
		const view = await renderPlayer({ token: "first-token" });
		const rerenderWith = (token: string) =>
			view.rerender(
				<VideoPlayer src={PLAYLIST} token={token}>
					<VideoPlayerVideo />
				</VideoPlayer>,
			);

		rerenderWith("refreshed-token");
		act(() => latestEngine().emit("hlsError", { ...UNAUTHORIZED, fatal: false, details: "fragLoadError" }));
		rerenderWith("third-token");
		await act(settle);

		expect(engines).toHaveLength(1);
		// Playing on from its buffer, it may never stall: the new token likely ended the error.
		expect(player().hasAttribute("data-error")).toBe(false);
	});

	it("loads a stopped source again with a refreshed token, from where it was", async () => {
		const view = await renderPlayer({ token: "first-token" });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			video.currentTime = 42;
			video.dispatchEvent(new Event("timeupdate"));
			latestEngine().emit("hlsError", UNAUTHORIZED);
		});

		view.rerender(
			<VideoPlayer src={PLAYLIST} token="refreshed-token">
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await vi.waitFor(() => expect(engines).toHaveLength(2));
		act(() => {
			video.currentTime = 0;
			video.dispatchEvent(new Event("loadedmetadata"));
		});

		expect(video.currentTime).toBe(42);
		expect(player().hasAttribute("data-error")).toBe(false);
	});

	it("keeps the big play button away when a played source loads again with new credentials", async () => {
		const tree = (token: string) => (
			<VideoPlayer src={PLAYLIST} token={token}>
				<VideoPlayerVideo />
				<VideoPlayerBigPlay />
			</VideoPlayer>
		);
		const view = render(tree("first-token"));
		await vi.waitFor(() => expect(engines.length).toBeGreaterThan(0));
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			video.dispatchEvent(new Event("play"));
			video.dispatchEvent(new Event("pause"));
			latestEngine().emit("hlsError", UNAUTHORIZED);
		});

		view.rerender(tree("refreshed-token"));
		await vi.waitFor(() => expect(engines).toHaveLength(2));

		expect(view.container.querySelector('[data-slot="video-player-big-play"]')).toBeNull();
	});

	it("loads a source again with a token that arrived before its refusal did", async () => {
		const view = await renderPlayer({ token: "first-token" });
		view.rerender(
			<VideoPlayer src={PLAYLIST} token="refreshed-token">
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await act(settle);
		expect(engines).toHaveLength(1);

		// The request sent with the first token comes back refused.
		act(() => latestEngine().emit("hlsError", UNAUTHORIZED));

		await vi.waitFor(() => expect(engines).toHaveLength(2));
		expect(engines[0]?.isDestroyed).toBe(true);
	});

	it("holds the time it resumes at while the reloaded source loads", async () => {
		const times: number[] = [];
		const className = ({ currentTime }: VideoPlayerState) => {
			times.push(currentTime);
			return "player";
		};
		const view = await renderPlayer({ token: "first-token", className });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			video.currentTime = 42;
			video.dispatchEvent(new Event("timeupdate"));
			latestEngine().emit("hlsError", UNAUTHORIZED);
		});
		view.rerender(
			<VideoPlayer src={PLAYLIST} token="refreshed-token" className={className}>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await vi.waitFor(() => expect(engines).toHaveLength(2));

		// Loading again puts the element back at 0 before its metadata is in.
		act(() => {
			video.currentTime = 0;
			video.dispatchEvent(new Event("timeupdate"));
		});
		expect(times.at(-1)).toBe(42);
	});

	it("takes a rendition by its index, also as the string an agent's bridge passes", async () => {
		const controller = createVideoPlayerController();
		await renderPlayer({ controller });
		act(() => latestEngine().emit("hlsManifestParsed"));
		const engine = () => latestEngine() as FakeEngine & { currentLevel: number };

		act(() => controller.setQuality(1));
		expect(engine().currentLevel).toBe(1);
		act(() => controller.setQuality("0" as never));
		expect(engine().currentLevel).toBe(0);
		expect(controller.getState()?.quality).toBe(0);
		// Anything else hears which qualities there are.
		const qualities = "Qualities: -1 (automatic), 0 (360p), 1 (720p).";
		expect(() => controller.setQuality("auto" as never)).toThrow(`No quality auto. ${qualities}`);
		// Written as the state never reads: an agent's bridge would fail the second time it's asked for.
		expect(() => controller.setQuality("1.0" as never)).toThrow(`No quality 1.0. ${qualities}`);
		expect(() => controller.setQuality("" as never)).toThrow(`No quality . ${qualities}`);
		expect(() => controller.setQuality(null as never)).toThrow(`No quality null. ${qualities}`);
		expect(() => controller.setQuality(1.5)).toThrow(`No quality 1.5. ${qualities}`);
	});

	it("keeps a stopped source's error while its buffer plays on, and clears a lesser one once frames play", async () => {
		const view = await renderPlayer({});
		const video = view.container.querySelector("video") as HTMLVideoElement;
		const fire = (type: string) =>
			act(() => {
				video.dispatchEvent(new Event(type));
			});
		act(() => latestEngine().emit("hlsError", UNAUTHORIZED));
		fire("play");
		fire("playing");
		expect(player().hasAttribute("data-error")).toBe(true);

		view.rerender(
			<VideoPlayer src={OTHER_PLAYLIST}>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await vi.waitFor(() => expect(engines).toHaveLength(2));
		act(() => latestEngine().emit("hlsError", { ...UNAUTHORIZED, fatal: false, details: "fragLoadError" }));
		expect(player().hasAttribute("data-error")).toBe(true);
		fire("playing");
		expect(player().hasAttribute("data-error")).toBe(false);
	});

	it("loads a stopped source again with credentials that come after its buffer played on", async () => {
		const view = await renderPlayer({ token: "first-token" });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			latestEngine().emit("hlsError", UNAUTHORIZED);
			video.dispatchEvent(new Event("playing"));
		});

		view.rerender(
			<VideoPlayer src={PLAYLIST} token="refreshed-token">
				<VideoPlayerVideo />
			</VideoPlayer>,
		);

		await vi.waitFor(() => expect(engines).toHaveLength(2));
	});

	it("loads a stopped source again even when a lesser error follows the refusal, or onError throws", async () => {
		const onError = vi.fn((error: VideoPlayerError) => {
			if (error.fatal) throw new Error("the app's own bug");
		});
		const view = await renderPlayer({ token: "first-token", onError });
		view.rerender(
			<VideoPlayer src={PLAYLIST} token="refreshed-token" onError={onError}>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await act(settle);

		act(() => {
			expect(() => latestEngine().emit("hlsError", UNAUTHORIZED)).toThrow("the app's own bug");
			latestEngine().emit("hlsError", { ...UNAUTHORIZED, fatal: false, details: "fragLoadError" });
		});

		await vi.waitFor(() => expect(engines).toHaveLength(2));
	});

	it("picks a reloaded source up where it was, at a seek made meanwhile, and plays on if it was playing", async () => {
		const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
		const controller = createVideoPlayerController();
		const times: number[] = [];
		const className = ({ currentTime }: VideoPlayerState) => {
			times.push(currentTime);
			return "player";
		};
		const view = await renderPlayer({ token: "first-token", initialTime: 42, controller, className });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		const loadMetadata = () =>
			act(() => {
				video.currentTime = 0;
				video.dispatchEvent(new Event("loadedmetadata"));
			});
		loadMetadata();
		// Refused before any timeupdate: the reload still knows the source was at 42.
		act(() => {
			video.dispatchEvent(new Event("play"));
			latestEngine().emit("hlsError", UNAUTHORIZED);
		});
		view.rerender(
			<VideoPlayer
				src={PLAYLIST}
				token="refreshed-token"
				initialTime={42}
				controller={controller}
				className={className}
			>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await vi.waitFor(() => expect(engines).toHaveLength(2));
		expect(times.at(-1)).toBe(42);
		play.mockClear();

		act(() => controller.seek(60));
		loadMetadata();

		expect(video.currentTime).toBe(60);
		expect(play).toHaveBeenCalledTimes(1);
		play.mockRestore();
	});

	it("starts each source at its own initialTime, again on one it came back to", async () => {
		const view = await renderPlayer({ src: "https://cdn.example.com/lesson-1.mp4", initialTime: 42 });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		const show = (src: string, initialTime?: number) => {
			view.rerender(
				<VideoPlayer src={src} initialTime={initialTime}>
					<VideoPlayerVideo />
				</VideoPlayer>,
			);
			act(() => {
				video.currentTime = 0;
				video.dispatchEvent(new Event("loadedmetadata"));
			});
			return video.currentTime;
		};
		act(() => {
			video.dispatchEvent(new Event("loadedmetadata"));
		});
		expect(video.currentTime).toBe(42);

		expect(show("https://cdn.example.com/lesson-2.mp4", 90)).toBe(90);
		expect(show("https://cdn.example.com/lesson-3.mp4")).toBe(0);
		expect(show("https://cdn.example.com/lesson-2.mp4", 90)).toBe(90);
	});

	it("starts a source refused before it began at its initialTime, playing if the viewer pressed play", async () => {
		const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
		const view = await renderPlayer({ token: "first-token", initialTime: 120 });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			latestEngine().emit("hlsError", UNAUTHORIZED);
			video.dispatchEvent(new Event("play"));
		});
		view.rerender(
			<VideoPlayer src={PLAYLIST} token="refreshed-token" initialTime={120}>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		await vi.waitFor(() => expect(engines).toHaveLength(2));
		play.mockClear();

		act(() => {
			video.dispatchEvent(new Event("loadedmetadata"));
		});

		expect(video.currentTime).toBe(120);
		expect(play).toHaveBeenCalledTimes(1);
		play.mockRestore();
	});

	describe("a play or pause while a stopped source reloads", () => {
		// Playing at 30 when the token is refused, then reloading with a new one. The load pauses the element without
		// an event, as browsers do: `pause()` is a no-op here, and `play()` fires no event.
		async function reloadWhilePlaying() {
			const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
			vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
			const controller = createVideoPlayerController();
			const view = await renderPlayer({ token: "first-token", controller });
			const video = view.container.querySelector("video") as HTMLVideoElement;
			act(() => {
				video.currentTime = 30;
				video.dispatchEvent(new Event("play"));
				video.dispatchEvent(new Event("timeupdate"));
				latestEngine().emit("hlsError", UNAUTHORIZED);
			});
			view.rerender(
				<VideoPlayer src={PLAYLIST} token="refreshed-token" controller={controller}>
					<VideoPlayerVideo />
				</VideoPlayer>,
			);
			await vi.waitFor(() => expect(engines).toHaveLength(2));
			const fire = (type: string) =>
				act(() => {
					video.dispatchEvent(new Event(type));
				});
			return { play, controller, video, fire };
		}

		afterEach(() => vi.restoreAllMocks());

		it("plays on where it was when nothing happens meanwhile", async () => {
			const { play, video, fire } = await reloadWhilePlaying();
			play.mockClear();
			fire("loadedmetadata");
			expect(video.currentTime).toBe(30);
			expect(play).toHaveBeenCalledTimes(1);
		});

		it("stays paused after a pause from an app or an agent, which fires no event", async () => {
			const { play, controller, fire } = await reloadWhilePlaying();
			act(() => controller.pause());
			play.mockClear();
			fire("loadedmetadata");
			expect(play).not.toHaveBeenCalled();
		});

		it("stays paused after the viewer played and paused the element", async () => {
			const { play, fire } = await reloadWhilePlaying();
			fire("play");
			fire("pause");
			play.mockClear();
			fire("loadedmetadata");
			expect(play).not.toHaveBeenCalled();
		});

		it("plays on after a pause then a play from the api, even one that fires no event", async () => {
			const { play, controller, fire } = await reloadWhilePlaying();
			act(() => controller.pause());
			act(() => {
				void controller.play();
			});
			play.mockClear();
			fire("loadedmetadata");
			expect(play).toHaveBeenCalledTimes(1);
		});
	});

	it("plays on through a second reload when it was playing before the first", async () => {
		const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
		const view = await renderPlayer({ token: "first-token" });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		const refuseThenRefresh = async (token: string, engineCount: number) => {
			act(() => latestEngine().emit("hlsError", UNAUTHORIZED));
			view.rerender(
				<VideoPlayer src={PLAYLIST} token={token}>
					<VideoPlayerVideo />
				</VideoPlayer>,
			);
			await vi.waitFor(() => expect(engines).toHaveLength(engineCount));
		};
		act(() => {
			video.currentTime = 42;
			video.dispatchEvent(new Event("play"));
			video.dispatchEvent(new Event("timeupdate"));
		});
		// Nothing happens during the reloads: only the first one's resume says it was playing.
		await refuseThenRefresh("second-token", 2);
		await refuseThenRefresh("third-token", 3);
		play.mockClear();

		act(() => {
			video.currentTime = 0;
			video.dispatchEvent(new Event("loadedmetadata"));
		});

		expect(video.currentTime).toBe(42);
		expect(play).toHaveBeenCalledTimes(1);
		play.mockRestore();
	});

	it("keeps the viewer's play through a second reload before the first picked up", async () => {
		const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
		const view = await renderPlayer({ token: "first-token" });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		const refuseThenRefresh = async (token: string, engineCount: number) => {
			act(() => latestEngine().emit("hlsError", UNAUTHORIZED));
			view.rerender(
				<VideoPlayer src={PLAYLIST} token={token}>
					<VideoPlayerVideo />
				</VideoPlayer>,
			);
			await vi.waitFor(() => expect(engines).toHaveLength(engineCount));
		};
		act(() => {
			video.currentTime = 42;
			video.dispatchEvent(new Event("timeupdate"));
		});
		await refuseThenRefresh("second-token", 2);
		// Paused at 42 when it was refused; the viewer plays while it reloads.
		act(() => {
			video.dispatchEvent(new Event("play"));
		});
		await refuseThenRefresh("third-token", 3);
		play.mockClear();

		act(() => {
			video.currentTime = 0;
			video.dispatchEvent(new Event("loadedmetadata"));
		});

		expect(video.currentTime).toBe(42);
		expect(play).toHaveBeenCalledTimes(1);
		play.mockRestore();
	});

	it("keeps a seek to the start made during a reload through a second one, over the initialTime", async () => {
		const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
		const controller = createVideoPlayerController();
		const times: number[] = [];
		const className = ({ currentTime }: VideoPlayerState) => {
			times.push(currentTime);
			return "player";
		};
		const view = await renderPlayer({ token: "first-token", initialTime: 120, controller, className });
		const video = view.container.querySelector("video") as HTMLVideoElement;
		const refuseThenRefresh = async (token: string, engineCount: number) => {
			act(() => latestEngine().emit("hlsError", UNAUTHORIZED));
			view.rerender(
				<VideoPlayer src={PLAYLIST} token={token} initialTime={120} controller={controller} className={className}>
					<VideoPlayerVideo />
				</VideoPlayer>,
			);
			await vi.waitFor(() => expect(engines).toHaveLength(engineCount));
		};
		act(() => {
			video.dispatchEvent(new Event("play"));
		});
		await refuseThenRefresh("second-token", 2);
		act(() => controller.seek(0));
		await refuseThenRefresh("third-token", 3);

		act(() => {
			video.dispatchEvent(new Event("loadedmetadata"));
		});

		expect(video.currentTime).toBe(0);
		expect(times.at(-1)).toBe(0);
		play.mockRestore();
	});

	it("applies initialTime to a video element that takes the place of one it was applied to", async () => {
		const renderWith = (key: string) => (
			<VideoPlayer src="https://cdn.example.com/lesson-1.mp4" initialTime={42}>
				<VideoPlayerVideo key={key} />
			</VideoPlayer>
		);
		const view = render(renderWith("first"));
		act(() => {
			view.container.querySelector("video")?.dispatchEvent(new Event("loadedmetadata"));
		});

		view.rerender(renderWith("second"));
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			video.dispatchEvent(new Event("loadedmetadata"));
		});

		expect(video.currentTime).toBe(42);
	});
});

describe("video player metrics across sources", () => {
	it("sends the last beacon of an hls.js view that ends on a new source as hls.js's, with its own media", async () => {
		const requests: string[] = [];
		vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
			requests.push(String(init?.body ?? ""));
			return new Response(null, { status: 204 });
		});
		Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: () => false });
		const view = await renderPlayer({});
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			for (const type of ["play", "playing"]) video.dispatchEvent(new Event(type));
		});

		view.rerender(
			<VideoPlayer src={OTHER_PLAYLIST}>
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		vi.unstubAllGlobals();

		const beacons = requests.map((body) => JSON.parse(body) as { key: string; engine: string });
		expect(beacons[0]).toMatchObject({ key: "video/a/hls/playlist.m3u8", engine: "hls.js" });
	});

	it("measures a file that replaces an HLS playlist as the element's own playback, not hls.js's", async () => {
		const requests: string[] = [];
		vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
			requests.push(String(init?.body ?? ""));
			return new Response(null, { status: 204 });
		});
		Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: () => false });
		const view = await renderPlayer({});

		view.rerender(
			<VideoPlayer src="https://cdn.example.com/v1/media/video/c/clip.mp4">
				<VideoPlayerVideo />
			</VideoPlayer>,
		);
		const video = view.container.querySelector("video") as HTMLVideoElement;
		act(() => {
			for (const type of ["play", "playing", "ended"]) video.dispatchEvent(new Event(type));
		});
		vi.unstubAllGlobals();

		const beacons = requests.map((body) => JSON.parse(body) as { key: string; engine: string });
		expect(beacons.at(-1)).toMatchObject({ key: "video/c/clip.mp4", engine: "progressive" });
	});
});

describe("video player quality menu", () => {
	it("offers the playlist's renditions and Auto once it's parsed, and plays the one picked", async () => {
		await renderPlayer({});
		expect(screen.queryByRole("button", { name: /^Video quality/ })).toBeNull();

		act(() => latestEngine().emit("hlsManifestParsed"));
		const button = () => screen.getByRole("button", { name: /^Video quality: / });
		expect(button().getAttribute("aria-label")).toBe("Video quality: Auto");

		await act(async () => {
			fireEvent.click(button());
			await settle();
		});
		await act(async () => {
			// jsdom has no popover API: it takes the open popup for hidden.
			fireEvent.click(screen.getByRole("menuitemradio", { name: "720p", hidden: true }));
			await settle();
		});

		expect(latestEngine().currentLevel).toBe(1);
		expect(button().getAttribute("aria-label")).toBe("Video quality: 720p");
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
