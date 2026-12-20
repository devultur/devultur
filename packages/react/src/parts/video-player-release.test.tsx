// @vitest-environment jsdom
import { act, fireEvent } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { expect, it } from "vitest";
import { pause, pointer, renderSeekBar, SRC, time } from "./seek-test-setup";
import { VideoPlayer, VideoPlayerTime, VideoPlayerVideo } from "./video-player";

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

it.each(["key", "touch"])("moves from the thumb displayed during an unfinished %s gesture", async (source) => {
	const { control, video, thumb, seek } = await renderSeekBar();
	if (source === "key") fireEvent.keyDown(seek, { key: "PageUp" });
	else fireEvent.pointerDown(control, { ...pointer(50, 8), pointerType: "touch", isPrimary: true });
	await act(settle);
	expect(control.hasAttribute("data-dragging")).toBe(source === "touch");
	const start = source === "key" ? 20 : 60;
	const point = { ...pointer(start / 1.2, 9), pointerType: "touch", isPrimary: true };
	fireEvent.pointerDown(thumb, point);
	fireEvent.keyUp(seek, { key: "PageUp" });
	await act(settle);
	expect(control.closest('[data-slot="slider"]')?.hasAttribute("data-dragging")).toBe(true);
	expect(control.querySelectorAll("[data-dragging]")).toHaveLength(3);
	fireEvent.pointerMove(document, { ...point, clientX: point.clientX + 10 });
	fireEvent.pointerUp(document, { ...point, buttons: 0 });
	expect(video.currentTime).toBe(start + 12);
	expect(control.querySelectorAll("[data-dragging]")).toHaveLength(0);
});

it.each(["key", "pointer"])("discards the %s preview on removing only the seek control", async (source) => {
	const { rerender, video, control, seek, playTo } = await renderSeekBar();
	if (source === "key") fireEvent.keyDown(seek, { key: "PageUp" });
	else fireEvent.pointerDown(control, pointer(50));
	await act(settle);
	rerender(
		<VideoPlayer src={SRC}>
			<VideoPlayerVideo />
			{null}
			<VideoPlayerTime />
		</VideoPlayer>,
	);
	await playTo(24);
	fireEvent.pointerMove(document, pointer(70));
	fireEvent.pointerUp(document, pointer(70));
	fireEvent.keyUp(document.body, { key: "PageUp" });
	expect([time(), video.currentTime]).toEqual(["0:24 / 2:00", 24]);
});

it.each(["before", "during"])("respects a fieldset disabled %s the drag", async (when) => {
	const { control, video } = await renderSeekBar();
	const parent = control.closest('[data-slot="video-player"]')!;
	const fieldset = document.createElement("fieldset");
	parent.parentElement!.insertBefore(fieldset, parent);
	fieldset.append(parent);
	try {
		if (when === "during") fireEvent.pointerDown(control, pointer(30));
		fieldset.disabled = true;
		await act(settle);
		if (when === "before") fireEvent.pointerDown(control, pointer(60));
		expect(control.hasAttribute("data-dragging")).toBe(false);
		fieldset.disabled = false;
		await act(settle);
		fireEvent.pointerMove(document, pointer(80));
		fireEvent.pointerUp(document, pointer(80));
		expect(video.currentTime).toBe(10);
	} finally {
		fieldset.replaceWith(parent);
	}
});

it.each(["tap", "drag", "escape"])("forwards only ordinary clicks after a %s", async (action) => {
	const { control, seek } = await renderSeekBar();
	fireEvent.pointerDown(control, pointer(30));
	if (action !== "tap") fireEvent.pointerMove(document, pointer(70));
	if (action === "escape") fireEvent.keyDown(seek, { key: "Escape" });
	fireEvent.pointerUp(control, { ...pointer(70), buttons: 0 });
	expect(fireEvent.click(control, { detail: 1 })).toBe(action === "tap");
	expect(fireEvent.click(control, { detail: 0 })).toBe(true);
});

it("releases Escape when another primary contact replaces a missing release elsewhere", async () => {
	const { control, playTo } = await renderSeekBar();
	const touch = { ...pointer(50, 8), pointerType: "touch", isPrimary: true };
	fireEvent.pointerDown(control, touch);
	fireEvent.pointerDown(document.body, { ...touch, pointerId: 9 });
	await playTo(18);
	expect(time()).toBe("0:18 / 2:00");
	expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(true);
});

it("keeps the screen reader adjustment after a held arrow", async () => {
	const { video, seek } = await renderSeekBar();
	fireEvent.keyDown(seek, { key: "ArrowRight" });
	await act(settle);
	fireEvent.change(seek, { target: { value: "42" } });
	fireEvent.keyUp(seek, { key: "ArrowRight" });
	expect(video.currentTime).toBe(42);
});

it("uses the visible thumb when two touches arrive before rendering", async () => {
	const { control, thumb, video } = await renderSeekBar();
	const first = { ...pointer(50, 8), pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true };
	const second = { ...first, pointerId: 9, clientX: 100 / 12 };
	await act(async () => {
		control.dispatchEvent(new PointerEvent("pointerdown", first));
		thumb.dispatchEvent(new PointerEvent("pointerdown", second));
		thumb.dispatchEvent(new PointerEvent("pointermove", { ...second, button: -1, clientX: second.clientX + 20 }));
		thumb.dispatchEvent(new PointerEvent("pointerup", { ...second, buttons: 0, clientX: second.clientX + 20 }));
		await settle();
	});
	expect(video.currentTime).toBe(34);
});

it.each([true, false])("isolates unrelated pointer IDs during a mouse drag (Escape %s)", async (cancel) => {
	const { control, video, seek } = await renderSeekBar();
	fireEvent.pointerDown(control, pointer(30));
	fireEvent.pointerMove(control, pointer(70));
	if (cancel) fireEvent.keyDown(seek, { key: "Escape" });
	const other = { ...pointer(20, 77), pointerType: "touch", isPrimary: true };
	fireEvent.pointerDown(document.body, other);
	fireEvent.pointerCancel(document.body, other);
	fireEvent.pointerUp(control, { ...pointer(70), buttons: 0 });
	expect(video.currentTime).toBe(cancel ? 10 : 84);
	expect(fireEvent.click(control, { detail: 1 })).toBe(false);
});

it.each(["stop", "prevent"])("retires a lost primary before a %s handler on the next press", async (how) => {
	const { control, playTo } = await renderSeekBar();
	const touch = { ...pointer(50, 8), pointerType: "touch", isPrimary: true };
	fireEvent.pointerDown(control, touch);
	control.addEventListener(
		"pointerdown",
		(event) => (how === "stop" ? event.stopPropagation() : event.preventDefault()),
		{ once: true },
	);
	fireEvent.pointerDown(control, { ...touch, pointerId: 9 });
	await playTo(28);
	expect(time()).toBe("0:28 / 2:00");
});
