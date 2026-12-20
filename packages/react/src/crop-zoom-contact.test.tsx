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
const cases = [false, true].flatMap((controlled) =>
	[true, false].flatMap((primaryFirst) =>
		["wheel", "slider"].flatMap((kind) =>
			[true, false].map((settled) => ({ kind, controlled, primaryFirst, settled })),
		),
	),
);
it.each(cases)("pinch with $kind settled=$settled controlled=$controlled primaryFirst=$primaryFirst", async ({
	kind,
	controlled,
	primaryFirst,
	settled,
}) => {
	const controller = createImageCropperController();
	const events = vi.fn();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				src="/a"
				mode="frame"
				controller={controller}
				crop={controlled ? crop : undefined}
				defaultCrop={controlled ? undefined : initial}
				onCropChange={controlled ? setCrop : undefined}
				onCropCommit={events}
			/>
		);
	}
	render(<Owner />);
	const target = await load("frame");
	const slider = screen.getByLabelText(/Zoom/i);
	fireEvent.pointerDown(target, down);
	fireEvent.pointerDown(target, second);
	const moved = { ...second, clientX: 560 };
	fireEvent.pointerMove(target, moved);
	await nextFrame();
	const pinched = controller.getCrop()!;
	expect(pinched.width).toBeLessThan(initial.width);
	if (kind === "wheel") fireEvent.wheel(target, { deltaY: -30, clientX: 500, clientY: 300 });
	else fireEvent.input(slider, { target: { value: "1.8" } });
	await act(settle);
	const zoomed = controller.getCrop()!;
	expect(zoomed.width).not.toBe(pinched.width);
	async function finishZoom() {
		if (kind === "slider") fireEvent.change(slider);
		else await act(() => new Promise<void>((resolve) => setTimeout(resolve, 350)));
		await act(settle);
	}
	if (settled) await finishZoom();
	const last = primaryFirst ? moved : down;
	fireEvent.pointerUp(target, { ...(primaryFirst ? down : moved), buttons: 0 });
	fireEvent.pointerUp(target, { ...last, buttons: 0 });
	await act(settle);
	if (!settled) await finishZoom();
	const details = settled
		? { reason: kind === "wheel" ? "wheel" : "zoom-input" }
		: { reason: "pinch", event: expect.objectContaining({ pointerId: last.pointerId }) };
	expect(events).toHaveBeenCalledExactlyOnceWith(zoomed, expect.objectContaining(details));
	expect(controller.getCrop()).toEqual(zoomed);
});
