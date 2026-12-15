// @vitest-environment jsdom

import { useState } from "react";
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { sourceOf } from "@ui-sdk/core";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["crop"], "photo.png")) }));

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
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

async function move(clientY: number, pointerType = "mouse") {
	fireEvent.pointerMove(document, { ...pointer, clientY, pointerType });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

async function start(controlled: boolean, pointerType = "mouse") {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const commits = vi.fn();
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={controlled ? crop : undefined}
				onCropChange={controlled ? setCrop : undefined}
				onCropCommit={commits}
				onCrop={vi.fn()}
			/>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const top = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(top, { ...pointer, pointerType });
	await move(82, pointerType);
	fireEvent.keyDown(top, { key: "ArrowUp" });
	await act(settle);
	expect(controller.getCrop()).toMatchObject({ y: 41, height: 499 });
	commits.mockClear();
	return { controller, commits, top };
}

it.each(
	[true, false].flatMap((controlled) => [81, 79].map((clientY) => ({ controlled, clientY }))),
)("commits the released crop at $clientY (controlled=$controlled)", async ({ controlled, clientY }) => {
	const { controller, commits } = await start(controlled);
	await move(95);
	expect(controller.getCrop()).toMatchObject({ y: 55, height: 485 });
	const last = { ...pointer, clientY };
	act(() => {
		fireEvent.pointerMove(document, last);
		fireEvent.pointerUp(document, { ...last, buttons: 0 });
	});
	await act(settle);
	const final = { y: clientY - 40, height: 580 - clientY };
	expect(controller.getCrop()).toMatchObject(final);
	// Returning to the keyboard edit must not save it twice.
	expect(commits).toHaveBeenCalledTimes(clientY === 81 ? 0 : 1);
	if (clientY !== 81)
		expect(commits).toHaveBeenCalledWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/photo.png", expect.objectContaining(final), expect.anything());
});

it.each(["mouse", "touch", "pen"])("uses the SDK source for a synthetic %s release", async (pointerType) => {
	const { commits } = await start(false, pointerType);
	const last = { ...pointer, pointerType, clientY: 70 };
	const up = createEvent.pointerUp(document, { ...last, buttons: 0 });
	fireEvent.pointerMove(document, last);
	fireEvent(document, up);
	await act(settle);
	expect(sourceOf(up)).toBe("programmatic");
	expect(commits).toHaveBeenCalledOnce();
	expect(commits.mock.calls[0]![1]).toMatchObject({ event: up, reason: "drag", source: sourceOf(up) });
});

it.each(["+", "r", "setCrop"])("does not commit %s again when the pointer is released", async (action) => {
	const { controller, commits, top } = await start(false);
	if (action === "setCrop")
		act(() => {
			controller.setCrop({ ...controller.getCrop()!, x: 75 });
		});
	else fireEvent.keyDown(top, { key: action });
	await act(settle);
	const last = controller.getCrop();
	expect(commits).toHaveBeenCalledOnce();
	fireEvent.pointerUp(document, { ...pointer, clientY: 82, buttons: 0 });
	await act(settle);
	expect(commits).toHaveBeenCalledOnce();
	expect(commits.mock.calls[0]![0]).toEqual(last);
	expect(controller.getCrop()).toEqual(last);
});
