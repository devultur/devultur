// @vitest-environment jsdom
import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame, snapped } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const modes = ["frame", "box"] as const;
const both = [false, true];
it.each(
	modes.flatMap((mode) =>
		both.flatMap((back) => both.flatMap((cancel) => [1000, 1200].map((size) => ({ mode, back, cancel, size })))),
	),
)("source changed on load $mode back=$back cancel=$cancel size=$size", async ({ mode, back, cancel, size }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	let swap!: () => void;
	let redirect = true;
	function Owner() {
		const [src, setSrc] = useState("a");
		swap = () => setSrc("b");
		return (
			<ImageCropper
				src={src}
				mode={mode}
				controller={controller}
				onCropChange={(crop, details) => {
					events.push(`ask:${src}:${crop.width}`);
					if (src !== "b" || !redirect) return;
					redirect = false;
					if (cancel) details.cancel();
					flushSync(() => setSrc("c"));
					if (back) flushSync(() => setSrc("b"));
				}}
				onCropCommit={(crop) => events.push(`save:${src}:${crop.width}`)}
			/>
		);
	}
	render(<Owner />);
	async function ready(width: number) {
		const image = screen.getByRole("img");
		Object.defineProperties(image, {
			naturalWidth: { value: width, configurable: true },
			naturalHeight: { value: 600, configurable: true },
		});
		fireEvent.load(image);
		await act(settle);
	}
	await ready(1000);
	events.length = 0;
	act(swap);
	await ready(size);
	const width = mode === "box" ? size * 0.8 : size;
	expect(events).toEqual([`ask:b:${width}`]);
	expect(screen.getByRole("button", { name: "Crop image" })).toHaveProperty("disabled", true);
	await ready(back ? size : 1400);
	const current = back ? width : mode === "box" ? 1120 : 1400;
	const name = back ? "b" : "c";
	expect(events.slice(1)).toEqual([`ask:${name}:${current}`, `save:${name}:${current}`]);
	expect(controller.getCrop()?.width).toBe(current);
});
it.each(
	["slider", "wheel"].flatMap((kind) =>
		["arrow", "command"].flatMap((action) => both.map((copy) => ({ kind, action, copy }))),
	),
)("preserves $kind when $action rejected by parent copy=$copy", async ({ kind, action, copy }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				mode="frame"
				src="a"
				controller={controller}
				crop={crop}
				onCropChange={(next, details) => {
					if (details.reason === "wheel" || details.reason === "zoom-input") setCrop(next);
					else if (copy) setCrop({ ...crop! });
				}}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.width}`)}
			/>
		);
	}
	render(<Owner />);
	const target = await load("frame");
	const slider = screen.getByLabelText(/Zoom/i);
	if (kind === "wheel") fireEvent.wheel(target, { clientX: 500, clientY: 300, deltaY: -30 });
	else fireEvent.input(slider, { target: { value: "1.8" } });
	await act(settle);
	if (action === "arrow") fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	else
		act(() => {
			controller.setCrop(snapped);
		});
	await act(settle);
	if (kind === "wheel") await act(() => new Promise<void>((resolve) => setTimeout(resolve, 355)));
	else fireEvent.change(slider);
	await act(settle);
	expect(events).toEqual([kind === "wheel" ? "wheel:593" : "zoom-input:556"]);
});
const inputs = ["pointerMove", "scroll", "wheel", "click", "release", "capture"] as const;
it.each(
	modes.flatMap((mode) =>
		inputs.flatMap((input) =>
			both.flatMap((nested) =>
				(input === "release" || input === "capture" ? [true] : both).flatMap((active) =>
					both.map((refresh) => ({ mode, input, nested, active, refresh })),
				),
			),
		),
	),
)("two commands in $input $mode nested=$nested active=$active refresh=$refresh", async ({
	mode,
	input,
	nested,
	active,
	refresh,
}) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	let refreshLabel!: () => void;
	function run() {
		if (refresh) flushSync(refreshLabel);
		controller.setCrop({ ...initial, y: 43 });
		controller.flip();
	}
	function Owner() {
		const [label, setLabel] = useState("A");
		refreshLabel = () => setLabel("B");
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<>
				<button type="button" onPointerMove={run} onScroll={run} onWheel={run} onClick={run}>
					Apply
				</button>
				<ImageCropper
					mode={mode}
					aria-label={label}
					onPointerUpCapture={input === "capture" ? run : undefined}
					onPointerUp={input === "release" ? run : undefined}
					src="a"
					crop={crop}
					controller={controller}
					onCropChange={(next, details) => {
						if (nested && next.y === 43) {
							details.cancel();
							controller.setCrop(snapped);
							return;
						}
						setCrop(next);
					}}
					onCropCommit={(next) => events.push(`${next.y}:${next.flipX}`)}
				/>
			</>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	if (active) {
		fireEvent.pointerDown(target, down);
		fireEvent.pointerMove(target, { ...down, clientY: 79 });
		await nextFrame();
	}
	if (input !== "capture" && input !== "release") fireEvent[input](screen.getByText("Apply"));
	await act(settle);
	if (active) fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
	await act(settle);
	const y = nested ? 120 : 43;
	expect(events).toEqual([`${y}:false`, `${y}:true`]);
	expect(controller.getCrop()).toMatchObject({ y, flipX: true });
});
it.each([
	"click",
	"pointerMove",
	"wheel",
] as const)("reports cancellation of the second command during %s", async (input) => {
	const controller = createImageCropperController();
	const results: boolean[] = [];
	function issue() {
		results.push(controller.setCrop({ ...initial, y: 43 }), controller.flip());
	}
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<>
				<button type="button" onClick={issue} onWheel={issue} onPointerMove={issue}>
					Apply
				</button>
				<ImageCropper
					src="a"
					controller={controller}
					crop={crop}
					onCropChange={(next, details) => {
						if (next.flipX) return details.cancel();
						setCrop(next);
					}}
				/>
			</>
		);
	}
	render(<Owner />);
	await load("box");
	fireEvent[input](screen.getByText("Apply"));
	await act(settle);
	expect(controller.getCrop()).toMatchObject({ y: 43, flipX: false });
	expect(results).toEqual([true, false]);
});
