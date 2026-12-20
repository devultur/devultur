// @vitest-environment jsdom

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";
import {
	ImageCropperFlip,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperRotate,
	ImageCropperSelection,
	ImageCropperViewport,
	ImageCropperZoom,
} from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});
const modes = ["box", "frame"] as const;
it.each(
	modes.flatMap((mode) =>
		["set", "rotate", "flip", "zoom", "window", "document"].flatMap((action) =>
			[true, false].map((stop) => ({ mode, action, stop })),
		),
	),
)("reconciles $mode $action in release stop=$stop", async ({ mode, action, stop }) => {
	const controller = createImageCropperController();
	const visits: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		useEffect(() => {
			if (action !== "document" && action !== "window") return;
			const capture = action === "document" ? document : window;
			const up = (event: Event) => {
				visits.push("up");
				if (stop) event.stopImmediatePropagation();
			};
			const next = () => {
				visits.push("edit");
				flushSync(() => setCrop({ ...initial, y: 44 }));
			};
			document.addEventListener("pointerup", up);
			capture.addEventListener("mouseup", next, true);
			return () => {
				document.removeEventListener("pointerup", up);
				capture.removeEventListener("mouseup", next, true);
			};
		}, []);
		function change() {
			if (action === "set") controller.setCrop({ ...initial, y: 44 });
			if (action === "rotate") controller.rotate();
			if (action === "flip") controller.flip();
			if (action === "zoom") controller.setZoom(2);
		}
		return (
			<ImageCropper
				mode={mode}
				src="/a"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUp={stop ? change : undefined}
				onPointerUpCapture={stop ? undefined : change}
				onCropCommit={(value, details) => visits.push(`${details.reason}:${value.y}`)}
			/>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	fireEvent.pointerDown(target, down);
	fireEvent.pointerMove(target, { ...down, clientY: 79 });
	await nextFrame();
	const external = action === "window" || action === "document";
	act(() => {
		fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
		if (external) fireEvent.mouseUp(target);
	});
	await act(settle);
	expect(visits).toEqual(
		external ? ["up", `drag:${mode === "frame" ? 77 : 39}`, "edit"] : [`imperative:${controller.getCrop()?.y}`],
	);
});

it.each(
	modes.flatMap((mode) => ["rotate", "flip", "zoom"].map((action) => ({ mode, action }))),
)("adjusts $action during $mode without an extra drag", async ({ mode, action }) => {
	const events = vi.fn();
	const controller = createImageCropperController();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				src="/a"
				mode={mode}
				controller={controller}
				crop={crop}
				onCropChange={(next, details) =>
					setCrop(details.reason === "drag" ? next : { ...next, y: Math.floor(next.y / 16) * 16 })
				}
				onCropCommit={events}
				onCrop={vi.fn()}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<ImageCropperSelection>
						{mode === "box" && <ImageCropperHandle position="n" aria-label="Top edge" />}
					</ImageCropperSelection>
				</ImageCropperViewport>
				<ImageCropperZoom aria-label="Zoom" />
				<ImageCropperRotate>Rotate</ImageCropperRotate>
				<ImageCropperFlip>Flip</ImageCropperFlip>
			</ImageCropper>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	fireEvent.pointerDown(target, down);
	fireEvent.pointerMove(target, { ...down, clientY: 79 });
	await nextFrame();
	if (action === "zoom") {
		const slider = screen.getByLabelText("Zoom");
		fireEvent.input(slider, { target: { value: "1.8" } });
		fireEvent.change(slider);
	} else fireEvent.click(screen.getByText(action === "flip" ? "Flip" : "Rotate"));
	await act(settle);
	const accepted = controller.getCrop();
	fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
	await act(settle);
	expect(events).toHaveBeenCalledExactlyOnceWith(
		accepted,
		expect.objectContaining({ reason: action === "zoom" ? "zoom-input" : `${action}-press` }),
	);
});
