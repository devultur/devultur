// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const down = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, clientX: 500, clientY: 100 };
const actions = ["ArrowUp", "blocked", "cancel", "+", "r", "setCrop", "stop"] as const;
it.each(
	(["box", "frame"] as const).flatMap((mode) =>
		[true, false].flatMap((controlled) => actions.map((action) => ({ mode, controlled, action }))),
	),
)("finishes $mode after $action (controlled=$controlled)", async ({ mode, controlled, action }) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<ImageCropper
				mode={mode}
				src="/photo.png"
				controller={controller}
				crop={controlled ? crop : undefined}
				defaultCrop={controlled ? undefined : crop}
				onCropChange={(next, details) => {
					if (action === "cancel" && details.reason === "step-key") return details.cancel();
					if (controlled) setCrop(next);
				}}
				onCropCommit={commits}
				onPointerUp={action === "stop" ? (event) => event.stopPropagation() : undefined}
			/>
		);
	}
	render(<Owner />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const target =
		mode === "box"
			? screen.getByRole("slider", { name: "Top edge" })
			: document.querySelector('[data-slot="image-cropper-viewport"]')!;
	async function move(clientY: number) {
		fireEvent.pointerMove(target, { ...down, clientY });
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
		await act(settle);
	}
	fireEvent.pointerDown(target, down);
	await move(action === "blocked" ? (mode === "box" ? 40 : 180) : 82);
	const keyTarget = mode === "box" ? target : document.querySelector('[data-slot="image-cropper-selection"]')!;
	const first = controller.getCrop();
	if (action === "setCrop")
		act(() => {
			controller.setCrop({ ...controller.getCrop()!, x: 75 });
		});
	else if (action !== "stop")
		fireEvent.keyDown(keyTarget, { key: action === "cancel" || action === "blocked" ? "ArrowUp" : action });
	await act(settle);
	const previous = controller.getCrop();
	if (action === "blocked" || action === "cancel") expect(previous).toEqual(first);
	if (action === "ArrowUp") expect(previous).not.toEqual(first);
	commits.mockClear();
	await move(65);
	expect(controller.getCrop()).not.toEqual(previous);
	fireEvent.pointerUp(target, { ...down, clientY: 65, buttons: 0 });
	await act(settle);
	expect(document.querySelector("[data-dragging]")).toBeNull();
	expect(commits).toHaveBeenCalledExactlyOnceWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
});
