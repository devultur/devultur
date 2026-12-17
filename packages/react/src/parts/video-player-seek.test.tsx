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

const pointer = (x: number, pointerId = 1) => ({
	clientX: x,
	clientY: 5,
	button: 0,
	buttons: 1,
	pointerId,
	pointerType: "mouse",
});

// A video, two minutes long unless said otherwise, playing at 0:10 unless said otherwise.
async function renderSeekBar({ duration = 120, at = 10 } = {}) {
	const view = render(
		<VideoPlayer src={SRC}>
			<VideoPlayerVideo />
			<VideoPlayerSeek />
			<VideoPlayerTime />
		</VideoPlayer>,
	);
	const video = view.container.querySelector("video") as HTMLVideoElement;
	await act(async () => {
		durations.set(video, duration);
		video.dispatchEvent(new Event("loadedmetadata"));
		times.set(video, at);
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
	const thumb = view.container.querySelector("[data-slot='slider-thumb']") as HTMLElement;
	return { video, control, thumb, playTo, seek: screen.getByRole("slider", { name: "Seek" }) };
}

const time = () => document.querySelector("[data-slot='video-player-time']")?.textContent;
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));

it.each(["mouse", "touch", "pen"])("ends a %s seek even when an ancestor stops release", async (pointerType) => {
	const { video, control, playTo, thumb, seek } = await renderSeekBar();
	const event = { ...pointer(50), isPrimary: true, pointerType };
	const parent = control.closest("[data-slot=video-player]")!;
	parent.addEventListener("pointerup", (release) => release.stopPropagation(), { once: true });
	await act(async () => fireEvent.pointerDown(control, event));
	await act(async () => fireEvent.pointerUp(control, { ...event, buttons: 0 }));
	await pause();
	expect(video.currentTime).toBe(60);
	expect(thumb.hasAttribute("data-dragging")).toBe(false);
	fireEvent.keyDown(seek, { key: "Escape" });
	await playTo(22);
	expect(time()).toBe("0:22 / 2:00");
});

it.each(
	["mouse", "touch", "pen"].flatMap((pointerType) => ["thumb", "track"].map((origin) => ({ origin, pointerType }))),
)("keeps the final $pointerType sample from the $origin on stopped release", async ({ origin, pointerType }) => {
	const { video, control, thumb, playTo } = await renderSeekBar();
	const target = origin === "thumb" ? thumb : control;
	const move = { ...pointer(70), isPrimary: true, pointerType };
	target
		.closest("[data-slot=video-player]")!
		.addEventListener("pointerup", (event) => event.stopPropagation(), { once: true });
	await act(async () => fireEvent.pointerDown(target, { ...move, clientX: origin === "thumb" ? 8.333 : 50 }));
	await act(async () => {
		fireEvent.pointerMove(target, move);
		fireEvent.pointerUp(target, { ...move, buttons: 0 });
		await settle();
	});
	expect(video.currentTime).toBe(84);
	expect(thumb.hasAttribute("data-dragging")).toBe(false);
	const second = { ...pointer(30, 2), isPrimary: true, pointerType: pointerType === "touch" ? "pen" : "touch" };
	await act(async () => {
		fireEvent.pointerDown(control, second);
		fireEvent.pointerUp(control, { ...second, buttons: 0 });
		await settle();
	});
	expect(video.currentTime).toBe(36);
	await playTo(22);
	expect(time()).toBe("0:22 / 2:00");
});

const followUps = ["hover", "escape", "touch", "arrow"] as const;
it.each(followUps)("seals the last sample before an immediate %s", async (followUp) => {
	const { control, thumb, video, seek, playTo } = await renderSeekBar();
	const pen = { ...pointer(70, 17), pointerType: "pen", isPrimary: true };
	control
		.closest("[data-slot=video-player]")!
		.addEventListener("pointerup", (event) => event.stopPropagation(), { once: true });
	fireEvent.pointerDown(thumb, { ...pen, clientX: 100 / 12 });
	fireEvent.pointerMove(thumb, { ...pen, button: -1 });
	fireEvent.pointerUp(thumb, { ...pen, buttons: 0 });
	if (followUp === "hover") fireEvent.pointerMove(document.body, { ...pen, clientX: 90, button: -1, buttons: 0 });
	if (followUp === "touch") {
		const next = { ...pointer(30, 18), isPrimary: true, pointerType: "touch" };
		fireEvent.pointerDown(control, next);
		fireEvent.pointerUp(control, { ...next, buttons: 0 });
	}
	if (followUp === "arrow" || followUp === "escape") {
		const key = followUp === "arrow" ? "ArrowRight" : "Escape";
		fireEvent.keyDown(seek, { key });
		fireEvent.keyUp(seek, { key });
	}
	await act(settle);
	expect(video.currentTime).toBe(followUp === "touch" ? 36 : followUp === "arrow" ? 85 : 84);
	expect(document.activeElement).toBe(seek);
	await playTo(19);
	expect(time()).toBe("0:19 / 2:00");
});

it("mirrors a right-to-left seek and leaves the released pen behind", async () => {
	const { control, video } = await renderSeekBar();
	const track = control.querySelector<HTMLElement>('[data-slot="slider-track"]')!;
	track.style.direction = "rtl";
	const point = { ...pointer(25), pointerType: "pen", isPrimary: true };
	fireEvent.pointerDown(control, point);
	fireEvent.pointerUp(control, { ...point, buttons: 0 });
	fireEvent.pointerMove(document.body, { ...point, buttons: 0, clientX: 90 });
	expect(video.currentTime).toBe(90);
});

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
		await playTo(20);
		await act(async () => {
			fireEvent.keyDown(seek, { key: "Escape" });
			fireEvent.keyUp(seek, { key: "Escape" });
		});
		await pause();
		expect(video.currentTime).toBe(20);

		await playTo(30);
		expect(seek.getAttribute("aria-valuetext")).toBe("0:30 / 2:00");
		expect(time()).toBe("0:30 / 2:00");
	});

	it("seeks where it's let go, even back where the drag began while playback went on", async () => {
		const { video, control, seek, playTo } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await playTo(20);
		await act(async () => fireEvent.pointerMove(document, pointer(8.4)));
		await act(async () => fireEvent.pointerUp(document, pointer(8.4)));
		await pause();

		expect(video.currentTime).toBe(10);
		expect(seek.getAttribute("aria-valuetext")).toBe("0:10 / 2:00");
	});

	it("keeps dragging when another finger comes up", async () => {
		const { video, control } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await act(async () => fireEvent.pointerUp(document, pointer(80, 2)));
		await pause();
		expect([video.currentTime, time()]).toEqual([10, "1:00 / 2:00"]);

		await act(async () => fireEvent.pointerUp(document, pointer(50)));
		await pause();
		expect(video.currentTime).toBe(60);
	});

	it("seeks with one tap of an arrow key from between two seconds, either way", async () => {
		const { video, seek } = await renderSeekBar({ at: 12.4 });
		const tap = async (key: string) => {
			await act(async () => fireEvent.keyDown(seek, { key }));
			await act(async () => fireEvent.keyUp(seek, { key }));
			await pause();
		};
		await tap("ArrowRight");
		expect(video.currentTime).toBe(13);
		await tap("ArrowLeft");
		expect(video.currentTime).toBe(12);
	});

	it("seeks where a held key comes up, Escape or not: only a drag has a thumb to put back", async () => {
		const { video, seek } = await renderSeekBar();
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight" }));
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight", repeat: true }));
		await act(async () => fireEvent.keyDown(seek, { key: "Escape" }));
		await act(async () => fireEvent.keyUp(seek, { key: "ArrowRight" }));
		await pause();
		expect(video.currentTime).toBe(12);
	});

	it("seeks for a thumb pressed, moved and let go within one frame, as a quick flick on a phone does", async () => {
		const { video, thumb } = await renderSeekBar({ at: 12.4 });
		await act(async () => fireEvent.pointerDown(thumb, pointer(10.3)));
		await act(async () => {
			fireEvent.pointerMove(document, pointer(30));
			fireEvent.pointerUp(document, pointer(30));
		});
		await pause();
		expect(video.currentTime).toBe(36);
	});

	it("seeks when a mouse's release was lost, as the slider ends its drag", async () => {
		const { video, control } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await act(async () => fireEvent.pointerMove(document, { ...pointer(50), buttons: 0 }));
		await pause();
		expect(video.currentTime).toBe(60);
	});

	it("seeks once, where the arrow comes up, when Shift comes up first", async () => {
		const { video, seek } = await renderSeekBar();
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight" }));
		await act(async () => fireEvent.keyUp(seek, { key: "Shift" }));
		await pause();
		expect(video.currentTime).toBe(10);

		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight", repeat: true }));
		await act(async () => fireEvent.keyUp(seek, { key: "ArrowRight" }));
		await pause();
		expect(video.currentTime).toBe(12);
	});

	it("seeks when ⌘ comes up during a held key, which macOS sends no keyup for", async () => {
		const { video, seek } = await renderSeekBar();
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight", metaKey: true }));
		await act(async () => fireEvent.keyUp(seek, { key: "Meta" }));
		await pause();
		expect(video.currentTime).toBe(11);
	});

	it("lets a pointer move the bar after a held key whose keyup never came", async () => {
		const { video, seek, control } = await renderSeekBar();
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight" }));
		await act(async () => fireEvent.pointerDown(control, pointer(80)));
		await act(async () => fireEvent.pointerUp(document, pointer(80)));
		await pause();
		expect(video.currentTime).toBe(96);
	});

	it("seeks where each tap of a key comes up, when a page around the player stops its keyup", async () => {
		const { video, seek } = await renderSeekBar();
		const handleKeyUp = (event: Event) => event.stopPropagation();
		document.body.addEventListener("keyup", handleKeyUp);
		try {
			for (const seconds of [11, 12, 13]) {
				await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight" }));
				await act(async () => fireEvent.keyUp(seek, { key: "ArrowRight" }));
				await pause();
				expect(video.currentTime).toBe(seconds);
			}
		} finally {
			document.body.removeEventListener("keyup", handleKeyUp);
		}
	});

	it("lets a new finger move the bar after one whose release never came", async () => {
		const { video, control } = await renderSeekBar();
		// The browser lost the first finger's release, so the next one is the only finger down: the primary one.
		const touch = (x: number, pointerId: number) => ({
			...pointer(x, pointerId),
			pointerType: "touch",
			isPrimary: true,
		});
		await act(async () => fireEvent.pointerDown(control, touch(50, 7)));
		await act(async () => fireEvent.pointerDown(control, touch(20, 8)));
		await act(async () => fireEvent.pointerUp(document, touch(20, 8)));
		await pause();
		expect(video.currentTime).toBe(24);
	});

	it("stops listening for a key once its gesture ended: its keyup later doesn't end a drag", async () => {
		const { video, seek, control } = await renderSeekBar();
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight" }));
		await act(async () => fireEvent.keyUp(seek, { key: "ArrowRight" }));
		await pause();
		expect(video.currentTime).toBe(11);

		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await act(async () => fireEvent.keyUp(document.body, { key: "ArrowRight" }));
		await pause();
		expect([video.currentTime, time()]).toEqual([11, "1:00 / 2:00"]);

		await act(async () => fireEvent.pointerUp(document, pointer(50)));
		await pause();
		expect(video.currentTime).toBe(60);
	});

	it("lets an arrow key go along with a drag: no seek where it comes up, and Escape still seeks nothing", async () => {
		const { video, seek, control, playTo } = await renderSeekBar();
		await act(async () => fireEvent.pointerDown(control, pointer(50)));
		await playTo(20);
		await act(async () => fireEvent.keyDown(seek, { key: "ArrowRight" }));
		await act(async () => fireEvent.keyUp(seek, { key: "ArrowRight" }));
		await pause();
		expect(video.currentTime).toBe(20);

		await act(async () => fireEvent.keyDown(seek, { key: "Escape" }));
		await act(async () => fireEvent.pointerUp(document, pointer(50)));
		await pause();
		expect([video.currentTime, time()]).toEqual([20, "0:20 / 2:00"]);
	});

	it("seeks along a clip shorter than two seconds", async () => {
		const { video, control } = await renderSeekBar({ duration: 1.9, at: 0.4 });
		await act(async () => fireEvent.pointerDown(control, pointer(99)));
		await act(async () => fireEvent.pointerUp(document, pointer(99)));
		await pause();
		expect(video.currentTime).toBeGreaterThan(0.4);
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
