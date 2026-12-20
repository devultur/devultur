// @vitest-environment jsdom
import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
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
it.each(
	(["box", "frame"] as const).flatMap((mode) =>
		[
			"photo",
			"stop",
			"keyup",
			"keydown",
			"focusin",
			"focusout",
			"pointercancel",
			"contextmenu",
			"dblclick",
			"click",
			"mouseup",
			...(mode === "frame" ? ["pinch"] : []),
		].map((action) => ({
			mode,
			action,
		})),
	),
)("boundaries $mode $action", async ({ mode, action }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	let edit!: () => void;
	function Owner() {
		const [src, setSrc] = useState("/a");
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		edit = () => {
			if (action === "photo" || action === "pinch") setSrc("/b");
			setCrop({ ...initial, y: 44 });
		};
		return (
			<ImageCropper
				src={src}
				mode={mode}
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onCropCommit={(next, details) => events.push(`${src}:${details.reason}:${next.y}`)}
			/>
		);
	}
	const listeners = new AbortController();
	const capture = ["photo", "stop", "pinch"].includes(action);
	document.addEventListener(
		"pointerup",
		(event) => {
			if (capture && action !== "stop") flushSync(edit);
			else event.stopImmediatePropagation();
		},
		{ capture, signal: listeners.signal, once: true },
	);
	if (!capture)
		(action === "mouseup" ? window : document).addEventListener(
			action,
			() => {
				events.push("edit");
				flushSync(edit);
			},
			{ capture: true, signal: listeners.signal, once: true },
		);
	try {
		render(<Owner />);
		const target = await load(mode);
		fireEvent.pointerDown(target, down);
		if (action === "pinch") {
			fireEvent.pointerDown(target, second);
			fireEvent.pointerMove(target, { ...second, clientX: 572 });
		} else fireEvent.pointerMove(target, { ...down, clientY: 79 });
		await nextFrame();
		const before = controller.getCrop();
		act(() => {
			fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
			if (!capture) fireEvent(target, new Event(action, { bubbles: true }));
			if (action === "pinch") fireEvent.pointerUp(target, { ...second, buttons: 0 });
		});
		await act(settle);
		if (action === "stop") {
			fireEvent.pointerMove(target, { ...down, clientY: 95, buttons: 0 });
			await nextFrame();
			expect(controller.getCrop()).toEqual(before);
			expect(document.querySelector("[data-dragging]")).toBeNull();
		}
		const expected =
			action === "photo" || action === "pinch" ? [] : [`/a:drag:${before?.y}`, ...(capture ? [] : ["edit"])];
		// The Window capture was registered before mounting. Its callback
		// necessarily runs first, but its edit must not replace the saved row.
		if (action === "mouseup") {
			expect(events).toEqual(["edit", `/a:drag:${before?.y}`]);
			expect(controller.getCrop()?.y).toBe(44);
		} else expect(events).toEqual(expected);
	} finally {
		listeners.abort();
	}
});
