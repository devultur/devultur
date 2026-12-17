// @vitest-environment jsdom
import { useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame, second, snapped } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

const both = [false, true];
const modes = ["box", "frame"] as const;
beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	vi.useRealTimers();
	cleanup();
	vi.restoreAllMocks();
});
const inputs = ["wheel", "slider"];
const actions = [
	"panBefore",
	"pinchBeforeCancel",
	"pair",
	"wheel",
	"zoom-input",
	"pan",
	"pinch",
	"panCancel",
	"pinchCancel",
	"arrow",
	"setCrop",
	"flip",
];
it.each(
	inputs.flatMap((kind) => actions.flatMap((action) => both.map((copy) => ({ kind, action, copy })))),
)("saves $kind once with $action copy=$copy", async ({ kind, action, copy }) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	const pointer = action.startsWith("pan") || action.startsWith("pinch");
	const pinch = action.startsWith("pinch");
	const labelled = action === "wheel" || action === "zoom-input" || action === "pair";
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				mode="frame"
				src="/a"
				crop={crop}
				controller={controller}
				onCropChange={(next, details) => {
					if (
						(pointer && ["drag", "pinch"].includes(details.reason)) ||
						(labelled && (next.width === 600 || (action === "pair" && (next.y === 43 || next.y === 44))))
					) {
						if (copy) setCrop({ ...crop! });
						return;
					}
					setCrop(next);
				}}
				onCropCommit={commits}
			/>
		);
	}
	render(<Owner />);
	const target = await load("frame");
	const slider = screen.getByLabelText(/Zoom/i);
	if (!labelled) fireEvent.pointerDown(target, down);
	if (pinch) fireEvent.pointerDown(target, second);
	if (action === "arrow") fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	if (action === "flip")
		act(() => {
			controller.flip();
		});
	if (action === "setCrop")
		act(() => {
			controller.setCrop({ ...initial, y: 43 });
		});
	await act(settle);
	commits.mockClear();
	if (action.includes("Before")) {
		fireEvent.pointerMove(target, pinch ? { ...second, clientX: 580 } : { ...down, clientY: 78 });
		await nextFrame();
	}
	// Both the SDK and the controlled fallback finish a wheel burst after
	// 300 ms. Browser frames can take longer than that on a busy test host.
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
	let elapsed = 0;
	async function advance(milliseconds: number) {
		await act(async () => {
			await vi.advanceTimersByTimeAsync(milliseconds);
		});
		elapsed += milliseconds;
	}
	if (kind === "wheel") fireEvent.wheel(target, { deltaY: -30, clientX: 500, clientY: 300 });
	else fireEvent.input(slider, { target: { value: "1.8" } });
	await advance(40);
	const accepted = controller.getCrop();
	if (action === "pair")
		act(() => {
			controller.setCrop({ ...initial, y: 43 });
			controller.setCrop({ ...initial, y: 44 });
		});
	else if (labelled)
		act(() => {
			controller.setCrop(snapped, { reason: action as "wheel" | "zoom-input" });
		});
	if (pointer && !action.includes("Before")) {
		fireEvent.pointerMove(target, pinch ? { ...second, clientX: 580 } : { ...down, clientY: 78 });
		await advance(16);
	}
	if (action.endsWith("Cancel")) fireEvent.keyDown(document, { key: "Escape" });
	else if (!labelled) {
		if (pinch) fireEvent.pointerUp(target, { ...second, buttons: 0 });
		fireEvent.pointerUp(target, { ...down, buttons: 0 });
	}
	await advance(299 - elapsed);
	expect(commits).not.toHaveBeenCalled();
	if (kind === "wheel") await advance(1);
	else fireEvent.change(slider);
	await advance(0);
	expect(controller.getCrop()).toEqual(accepted);
	expect(commits).toHaveBeenCalledExactlyOnceWith(
		accepted,
		expect.objectContaining({ reason: kind === "wheel" ? "wheel" : "zoom-input" }),
	);
});
it.each(
	modes.flatMap((mode) =>
		both.flatMap((layout) =>
			(["click", "wheel", "pointerMove", "scroll"] as const).map((input) => ({ mode, layout, input })),
		),
	),
)("effect in synchronous $input $mode layout=$layout", async ({ mode, layout, input }) => {
	const controller = createImageCropperController();
	const warn = vi.spyOn(console, "error").mockImplementation(() => {});
	const useOwnerEffect = layout ? useLayoutEffect : useEffect;
	const commits = vi.fn();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		const [ready, setReady] = useState(false);
		const activate = () => flushSync(() => setReady(true));
		useOwnerEffect(() => {
			if (ready) controller.setCrop(snapped);
		}, [ready]);
		return (
			<>
				<button type="button" onClick={activate} onPointerMove={activate} onWheel={activate} onScroll={activate}>
					Apply
				</button>
				<ImageCropper
					src="/a"
					mode={mode}
					crop={crop}
					onCropChange={setCrop}
					onCropCommit={commits}
					controller={controller}
				/>
			</>
		);
	}
	render(<Owner />);
	await load(mode);
	fireEvent[input](screen.getByText("Apply"));
	await act(settle);
	expect(commits).toHaveBeenCalledExactlyOnceWith(controller.getCrop(), expect.anything());
	expect(warn.mock.calls.flat().join()).not.toContain("flushSync");
});
it.each(modes)("disables unusable controls after first-load cancellation in %s", async (mode) => {
	const view = render(<ImageCropper mode={mode} src="/a" onCropChange={(_, details) => details.cancel()} />);
	await load(mode);
	expect(
		screen.getAllByRole("slider").filter((node) => node.tabIndex >= 0 && !node.hasAttribute("disabled")),
	).toHaveLength(0);
	view.rerender(<ImageCropper mode={mode} src="/b" />);
	fireEvent.load(screen.getByRole("img"));
	await act(settle);
	expect(screen.getByRole("slider", { name: "Crop" }).tabIndex).toBe(0);
});
it.each(["Right", "Bottom"])("respects the $0 edge at maximum zoom after a free resize", async (edge) => {
	const controller = createImageCropperController();
	render(<ImageCropper mode="box" controller={controller} src="/a" maxZoom={3} />);
	await load("box");
	const handle = screen.getByRole("slider", { name: `${edge} edge` });
	const key = edge === "Right" ? "ArrowLeft" : "ArrowUp";
	fireEvent.keyDown(handle, { key, shiftKey: true });
	act(() => {
		controller.setZoom(3);
	});
	await act(settle);
	const before = controller.getCrop();
	const size = edge === "Right" ? before!.width : before!.height;
	expect(size).toBeGreaterThanOrEqual(Number(handle.getAttribute("aria-valuemin")));
	fireEvent.keyDown(handle, { key });
	await act(settle);
	expect(controller.getCrop()).toEqual(before);
});
it.each([3, 10])("keeps the range reachable at %sx after making a square", async (maxZoom) => {
	const controller = createImageCropperController();
	render(<ImageCropper mode="box" controller={controller} src="/a" maxZoom={maxZoom} />);
	await load("box");
	const edge = screen.getByRole("slider", { name: "Right edge" });
	for (let step = 0; step < 32; step++) fireEvent.keyDown(edge, { key: "ArrowLeft", shiftKey: true });
	expect(controller.getCrop()).toMatchObject({ width: 480, height: 480 });
	for (let step = 0; step < 12; step++) fireEvent.keyDown(edge, { key: "+" });
	await act(settle);
	const before = controller.getCrop();
	expect(before?.width).toBe(Math.round(1000 / maxZoom));
	expect(Number(edge.getAttribute("aria-valuenow"))).toBe(before?.width);
	expect(Number(edge.getAttribute("aria-valuemin"))).toBe(before?.width);
	fireEvent.keyDown(edge, { key: "ArrowLeft" });
	await act(settle);
	expect(controller.getCrop()).toEqual(before);
});
it.each(
	[3, 10].flatMap((maxZoom) =>
		[420, 480, 720].flatMap((width) => ["key", "controller"].map((command) => ({ maxZoom, width, command }))),
	),
)("stays fixed at $maxZoom for $width and $command", async ({ maxZoom, width, command }) => {
	const commits = vi.fn();
	const controller = createImageCropperController();
	render(
		<ImageCropper
			src="/a"
			maxZoom={maxZoom}
			defaultCrop={{ ...initial, width }}
			controller={controller}
			onCropCommit={commits}
		/>,
	);
	await load("box");
	act(() => {
		controller.setZoom(maxZoom);
	});
	await act(settle);
	const accepted = controller.getCrop();
	expect(accepted!.width).toBeGreaterThanOrEqual(Math.round(1000 / maxZoom));
	commits.mockClear();
	for (let i = 0; i < 4; i++) {
		if (command === "key") fireEvent.keyDown(screen.getByRole("slider", { name: "Right edge" }), { key: "+" });
		else
			act(() => {
				controller.setZoom(maxZoom);
			});
	}
	await act(settle);
	expect(controller.getCrop()).toEqual(accepted);
	expect(commits).not.toHaveBeenCalled();
});

it.each(
	modes.flatMap((mode) => both.flatMap((layout) => both.map((before) => ({ mode, layout, before })))),
)("local effect $mode layout=$layout earlier=$before", async ({ mode, layout, before }) => {
	const controller = createImageCropperController();
	const warn = vi.spyOn(console, "error").mockImplementation(() => {});
	const useOwnerEffect = layout ? useLayoutEffect : useEffect;
	const commits = vi.fn();
	function Sibling() {
		const [ready, setReady] = useState(false);
		useOwnerEffect(() => {
			if (ready) controller.setCrop(snapped);
		}, [ready]);
		return (
			<button type="button" onClick={() => flushSync(() => setReady(true))}>
				Apply
			</button>
		);
	}
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<>
				{before && <Sibling />}
				<ImageCropper
					src="/a"
					mode={mode}
					crop={crop}
					onCropChange={setCrop}
					onCropCommit={commits}
					controller={controller}
				/>
				{!before && <Sibling />}
			</>
		);
	}
	render(<Owner />);
	await load(mode);
	fireEvent.click(screen.getByText("Apply"));
	await act(settle);
	expect(commits).toHaveBeenCalledExactlyOnceWith(controller.getCrop(), expect.anything());
	expect(warn.mock.calls.flat().join()).not.toContain("flushSync");
});
