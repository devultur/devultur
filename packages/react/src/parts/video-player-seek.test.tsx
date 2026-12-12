// @vitest-environment jsdom
// The seek bar's drag: what the bar and the time show while it lasts, and when the video seeks, or doesn't.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import { VideoPlayer, VideoPlayerSeek, VideoPlayerTime, VideoPlayerVideo } from "./video-player";

const SRC = "https://cdn.example.com/clip.mp4";
const durations = new WeakMap<HTMLMediaElement, number>();
const times = new WeakMap<HTMLMediaElement, number>();

beforeEach(() => {
	HTMLMediaElement.prototype.load = () => {};
	Object.defineProperty(HTMLMediaElement.prototype, "duration", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return durations.get(this) ?? Number.NaN;
		},
	});
	Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
		configurable: true,
		get(this: HTMLMediaElement) {
			return times.get(this) ?? 0;
		},
		set(this: HTMLMediaElement, seconds: number) {
			times.set(this, seconds);
		},
	});
	// jsdom lays nothing out: every element is 100 px wide, so a pointer at x = 50 is halfway along the bar.
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
		DOMRect.fromRect({ x: 0, y: 0, width: 100, height: 10 }),
	);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const pointer = (x: number) => ({ clientX: x, clientY: 5, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse" });

// A two-minute video playing at 0:10.
async function renderSeekBar() {
	const view = render(
		<VideoPlayer src={SRC}>
			<VideoPlayerVideo />
			<VideoPlayerSeek />
			<VideoPlayerTime />
		</VideoPlayer>,
	);
	const video = view.container.querySelector("video") as HTMLVideoElement;
	await act(async () => {
		durations.set(video, 120);
		video.dispatchEvent(new Event("loadedmetadata"));
		times.set(video, 10);
		video.dispatchEvent(new Event("timeupdate"));
		await settle();
	});
	const control = view.container.querySelector("[data-slot='slider-control']") as HTMLElement;
	const playTo = (seconds: number) =>
		act(async () => {
			times.set(video, seconds);
			video.dispatchEvent(new Event("timeupdate"));
			await settle();
		});
	return { video, control, playTo, seek: screen.getByRole("slider", { name: "Seek" }) };
}

const time = () => document.querySelector("[data-slot='video-player-time']")?.textContent;
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));

describe("the seek bar's drag", () => {
	it("shows where it's dragged on the bar and in the time, and seeks there once it's let go", async () => {
		const { video, control, seek } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));

		expect(seek.getAttribute("aria-valuetext")).toBe("1:00 / 2:00");
		expect(time()).toBe("1:00 / 2:00");
		expect(video.currentTime).toBe(10);

		await act(async () => fireEvent.pointerUp(document, pointer(50)));
		await pause();
		expect(video.currentTime).toBe(60);
	});

	it("keeps dragging through a key pressed on the way, like Shift", async () => {
		const { video, control, seek } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await act(async () => {
			fireEvent.keyDown(seek, { key: "Shift" });
			fireEvent.keyUp(seek, { key: "Shift" });
		});
		await pause();
		expect([video.currentTime, time()]).toEqual([10, "1:00 / 2:00"]);

		await act(async () => fireEvent.pointerUp(document, pointer(50)));
		await pause();
		expect(video.currentTime).toBe(60);
	});

	it("lets the drag go on Escape: no seek, and the bar follows playback again", async () => {
		const { video, control, seek, playTo } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await act(async () => {
			fireEvent.keyDown(seek, { key: "Escape" });
			fireEvent.keyUp(seek, { key: "Escape" });
		});
		await pause();
		await playTo(30);

		expect(video.currentTime).toBe(30);
		expect(seek.getAttribute("aria-valuetext")).toBe("0:30 / 2:00");
		expect(time()).toBe("0:30 / 2:00");
	});

	it("changes nothing for a drag back to where it began, while playback went on", async () => {
		const { video, control, seek, playTo } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await playTo(20);
		await act(async () => fireEvent.pointerMove(document, pointer(8.4)));
		await act(async () => fireEvent.pointerUp(document, pointer(8.4)));
		await pause();

		expect(video.currentTime).toBe(20);
		expect(seek.getAttribute("aria-valuetext")).toBe("0:20 / 2:00");
	});

	it("seeks at once for a screen reader's adjustment, which ends no gesture", async () => {
		const { video, seek, playTo } = await renderSeekBar();
		await act(async () => fireEvent.change(seek, { target: { value: "60" } }));
		expect(video.currentTime).toBe(60);

		await playTo(61);
		expect(seek.getAttribute("aria-valuetext")).toBe("1:01 / 2:00");
	});

	it("seeks at once when an agent sets the bar", async () => {
		const agent = createAgent();
		const { video } = await renderSeekBar();
		const bar = agent.snapshot().find((entry) => entry.component === "slider" && entry.label === "Seek");

		// The bridge checks the change took, so React renders as in a browser here, outside `act`.
		const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
		environment.IS_REACT_ACT_ENVIRONMENT = false;
		const result = await agent.act({ steps: [{ ref: bar?.ref ?? "", action: "setValue", args: [60] }] }).finally(() => {
			environment.IS_REACT_ACT_ENVIRONMENT = true;
		});
		expect(result).toMatchObject({ ok: true });
		expect(video.currentTime).toBe(60);
	});
});
