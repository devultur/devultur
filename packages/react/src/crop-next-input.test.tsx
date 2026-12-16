// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const pointer = {
	pointerId: 1,
	pointerType: "mouse",
	isPrimary: true,
	button: 0,
	buttons: 1,
	clientX: 500,
	clientY: 100,
};
const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
const inputs = ["mouseup", "focusin", "focusout", "keyup", "pointercancel", "contextmenu"];
it.each(
	inputs.flatMap((input) => [true, false].flatMap((preview) => [41, 44].map((y) => ({ input, preview, y })))),
)("keeps $input at $y separate after a stopped release (preview=$preview)", async ({ input, preview, y }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		function handleEdit() {
			events.push("edit");
			setCrop({ x: 100, y, width: 800, height: 540 - y });
		}
		return (
			<div onPointerUp={() => events.push("ancestor")}>
				<ImageCropper
					controller={controller}
					crop={crop}
					src="/photo.png"
					onCropChange={setCrop}
					onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
					onPointerUp={(event) => event.nativeEvent.stopImmediatePropagation()}
					onMouseUp={input === "mouseup" ? handleEdit : undefined}
					onFocus={input === "focusin" ? handleEdit : undefined}
					onBlur={input === "focusout" ? handleEdit : undefined}
					onKeyUp={input === "keyup" ? handleEdit : undefined}
					onPointerCancel={input === "pointercancel" ? handleEdit : undefined}
					onContextMenu={input === "contextmenu" ? handleEdit : undefined}
				/>
			</div>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	events.length = 0;
	const edge = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(edge, pointer);
	fireEvent.pointerMove(edge, { ...pointer, clientY: 82 });
	await nextFrame();
	fireEvent.keyDown(edge, { key: "ArrowUp" });
	await act(settle);
	fireEvent.pointerMove(edge, { ...pointer, clientY: 79 });
	if (preview) await nextFrame();
	act(() => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
		fireEvent(edge, new Event(input, { bubbles: true }));
	});
	await act(settle);
	await nextFrame();
	expect(controller.getCrop()?.y).toBe(y);
	expect(events).toEqual(["step-key:41", "ancestor", "drag:39", "edit"]);
});
