// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame, second, snapped } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const kinds = ["wheel", "slider"] as const;
it.each(
	kinds.flatMap((kind) => ["next", "photo", "adjust", "pending"].map((test) => ({ kind, test }))),
)("series $kind $test", async ({ kind, test }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	let replace!: () => void;
	function Owner() {
		const [src, setSrc] = useState("/a");
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		replace = () => {
			if (test !== "next") setSrc("/b");
			setCrop(snapped);
		};
		return (
			<ImageCropper
				src={src}
				mode="frame"
				controller={controller}
				crop={crop}
				onCropChange={(next) => setCrop(test === "adjust" && next.width === 800 ? { ...next, y: 44 } : next)}
				onCropCommit={(next) => events.push(`${src}:${next.width}:${next.y}`)}
			/>
		);
	}
	render(<Owner />);
	const viewport = await load("frame");
	const slider = screen.getByLabelText(/Zoom/i);
	async function move(zoom: number, deltaY: number) {
		if (kind === "slider") fireEvent.input(slider, { target: { value: String(zoom) } });
		else fireEvent.wheel(viewport, { deltaY, clientX: 500, clientY: 300 });
		await act(settle);
	}
	async function finish() {
		if (kind === "slider") fireEvent.change(slider);
		else await act(() => new Promise<void>((resolve) => setTimeout(resolve, 360)));
		await act(settle);
	}
	await move(2, -Math.log(1.6) * 100);
	if (test === "pending") {
		act(replace);
		await finish();
		expect(events).toEqual([]);
		return;
	}
	await move(1.25, Math.log(1.6) * 100);
	await finish();
	expect(controller.getCrop()?.width).toBe(800);
	if (test === "adjust") {
		expect(events).toEqual(["/a:800:44"]);
		return;
	}
	expect(events).toEqual([]);
	act(replace);
	if (test === "photo") {
		fireEvent.load(screen.getByRole("img"));
		await act(settle);
	}
	await move(1.25, Math.log(4 / 3) * 100);
	await finish();
	expect(controller.getCrop()?.width).toBe(800);
	expect(events).toEqual([test === "next" ? "/a:800:60" : "/b:800:60"]);
});
it.each(
	(["box", "frame"] as const).flatMap((mode) =>
		["set", "capture", "before", "key", "plus", "rotate", "backward"].map((command) => ({ mode, command })),
	),
)("series controlled $mode $command", async ({ mode, command }) => {
	const controller = createImageCropperController();
	const events = vi.fn();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				mode={mode}
				controller={controller}
				crop={crop}
				src="/a"
				onCropChange={(next) => setCrop({ ...next, y: Math.floor(next.y / 16) * 16 })}
				onPointerUpCapture={
					command === "capture" ? () => controller.setCrop({ ...controller.getCrop()!, y: 37 }) : undefined
				}
				onPointerUp={command === "set" ? () => controller.setCrop({ ...controller.getCrop()!, y: 43 }) : undefined}
				onCropCommit={events}
			/>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	if (["set", "before", "capture"].includes(command)) {
		fireEvent.pointerDown(target, down);
		fireEvent.pointerMove(target, { ...down, clientY: 79 });
		await nextFrame();
		if (command === "before")
			act(() => {
				controller.setCrop({ ...controller.getCrop()!, y: 37 });
			});
		fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
	} else
		fireEvent.keyDown(mode === "box" ? target : screen.getByRole("slider", { name: "Crop" }), {
			shiftKey: command === "backward",
			key: command === "key" ? "ArrowUp" : command === "plus" ? "+" : "r",
		});
	await act(settle);
	expect(events).toHaveBeenCalledExactlyOnceWith(controller.getCrop(), expect.anything());
});
it.each(
	[true, false].flatMap((primaryFirst) => [true, false].map((key) => ({ primaryFirst, key }))),
)("series pinch after key=$key primaryFirst=$primaryFirst", async ({ primaryFirst, key }) => {
	const controller = createImageCropperController();
	const events = vi.fn();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				src="/a"
				mode="frame"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onCropCommit={events}
			/>
		);
	}
	render(<Owner />);
	const viewport = await load("frame");
	fireEvent.pointerDown(viewport, down);
	fireEvent.pointerDown(viewport, second);
	fireEvent.pointerMove(viewport, { ...second, clientX: 560 });
	await act(settle);
	if (key) fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	else
		act(() => {
			controller.setZoom(2);
		});
	await act(settle);
	events.mockClear();
	fireEvent.pointerMove(viewport, { ...second, clientX: 600 });
	fireEvent.pointerUp(viewport, { ...(primaryFirst ? down : second), buttons: 0 });
	fireEvent.pointerUp(viewport, { ...(primaryFirst ? second : down), buttons: 0 });
	await act(settle);
	expect(events).toHaveBeenCalledExactlyOnceWith(
		controller.getCrop(),
		expect.objectContaining({ reason: "pinch", event: expect.objectContaining({ pointerId: primaryFirst ? 2 : 1 }) }),
	);
});
