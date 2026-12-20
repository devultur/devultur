// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame, second } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const modes = ["box", "frame"] as const;
const reasons = ["drag", "pinch", "wheel", "zoom-input", "step-key", "imperative", "aspect-ratio-change"] as const;
it.each(
	modes.flatMap((mode) =>
		reasons.flatMap((reason) =>
			(reason === "aspect-ratio-change" ? [false] : [true, false]).map((attached) => ({ mode, reason, attached })),
		),
	),
)("accepts controlled $reason commands in $mode with event=$attached", async ({ mode, reason, attached }) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	function Owner({ ratio }: { ratio?: number }) {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				src="/a"
				mode={mode}
				controller={controller}
				crop={crop}
				aspectRatio={ratio}
				onCropChange={(next) => setCrop({ ...next, y: 44 })}
				onCropCommit={commits}
			/>
		);
	}
	const view = render(<Owner />);
	await load(mode);
	if (reason === "aspect-ratio-change") view.rerender(<Owner ratio={1} />);
	else
		act(() => {
			controller.setZoom(2, { reason, event: attached ? new Event("custom") : undefined });
		});
	await act(settle);
	expect(controller.getCrop()?.y).toBe(44);
	expect(commits).toHaveBeenCalledExactlyOnceWith(controller.getCrop(), expect.objectContaining({ reason }));
});
const stages = ["change", "return", "pan", "pinch", "slider"] as const;
it.each(
	[false, true].flatMap((controlled) =>
		stages.flatMap((stage) =>
			(stage === "change" || stage === "return" ? ["wheel", "slider"] : ["wheel"]).map((kind) => ({
				controlled,
				stage,
				kind,
			})),
		),
	),
)("ends $kind before $stage controlled=$controlled", async ({ controlled, stage, kind }) => {
	const controller = createImageCropperController();
	const events = vi.fn();
	function Owner({ src }: { src: string }) {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				src={src}
				controller={controller}
				mode="frame"
				crop={controlled ? crop : undefined}
				defaultCrop={controlled ? undefined : initial}
				onCropChange={controlled ? setCrop : undefined}
				onCropCommit={(crop, details) => events(src, details.reason, crop)}
			/>
		);
	}
	const view = render(<Owner src="/a" />);
	const target = await load("frame");
	const slider = screen.getByLabelText(/Zoom/i);
	if (kind === "wheel") fireEvent.wheel(target, { deltaY: -30, clientX: 500, clientY: 300 });
	else fireEvent.input(slider, { target: { value: "1.8" } });
	await act(settle);
	const zoomed = controller.getCrop()!;
	if (stage === "change" || stage === "return") {
		view.rerender(<Owner src="/b" />);
		if (stage === "return") view.rerender(<Owner src="/a" />);
	} else if (stage === "slider") fireEvent.input(slider, { target: { value: "1.8" } });
	else {
		fireEvent.pointerDown(target, down);
		if (stage === "pinch") fireEvent.pointerDown(target, second);
		fireEvent.pointerMove(target, stage === "pinch" ? { ...second, clientX: 560 } : { ...down, clientY: 79 });
		await nextFrame();
	}
	await act(() => new Promise<void>((resolve) => setTimeout(resolve, 350)));
	if (kind === "slider" || stage === "slider") fireEvent.change(slider);
	if (stage === "change" || stage === "return") {
		expect(events).not.toHaveBeenCalled();
		return;
	}
	if (stage !== "slider") fireEvent.pointerUp(target, { ...down, buttons: 0 });
	if (stage === "pinch") fireEvent.pointerUp(target, { ...second, buttons: 0 });
	await act(settle);
	expect(events.mock.calls).toEqual([
		["/a", "wheel", zoomed],
		["/a", stage === "slider" ? "zoom-input" : stage === "pinch" ? "pinch" : "drag", controller.getCrop()],
	]);
});
