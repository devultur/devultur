// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["crop"], "output.png")) }));
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

async function load(width: number, height: number) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, {
		naturalWidth: { value: width, configurable: true },
		naturalHeight: { value: height, configurable: true },
	});
	fireEvent.load(image);
	await act(settle);
}

async function drag(handle: string, offsets: number[], pointerType = "mouse", horizontal = false) {
	const pointer = { pointerType, pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: 500, clientY: 100 };
	fireEvent.pointerDown(screen.getByRole("slider", { name: handle }), pointer);
	for (const offset of offsets) {
		fireEvent.pointerMove(document, {
			...pointer,
			[horizontal ? "clientX" : "clientY"]: (horizontal ? 500 : 100) + offset,
		});
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
	}
	fireEvent.pointerUp(document, {
		...pointer,
		[horizontal ? "clientX" : "clientY"]: (horizontal ? 500 : 100) + (offsets.at(-1) ?? 0),
		buttons: 0,
	});
	await act(settle);
}

it.each([
	{
		gesture: "a magnified edge",
		width: 200,
		height: 120,
		next: 210,
		minWidth: 168,
		offset: 1,
		handle: "Top edge",
		pointerType: "mouse",
	},
	{
		gesture: "a fractional touch",
		width: 1000,
		height: 600,
		next: 1010,
		minWidth: 856,
		offset: 0.2,
		handle: "Top edge",
		pointerType: "touch",
	},
	{
		gesture: "a vertical move",
		width: 1000,
		height: 600,
		next: 880,
		minWidth: undefined,
		offset: 0,
		handle: "Crop",
		pointerType: "mouse",
	},
	{
		gesture: "a horizontal move",
		width: 1000,
		height: 600,
		next: 880,
		minWidth: undefined,
		offset: 0,
		handle: "Crop",
		pointerType: "mouse",
		horizontal: true,
	},
])("keeps the original selection when $gesture returns to its origin", async ({
	width,
	height,
	next,
	minWidth,
	offset,
	handle,
	pointerType,
	horizontal,
}) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const onCrop = vi.fn();
	const onCropCommit = vi.fn();
	const props = { controller, onCrop, onCropCommit, minWidth, aspectRatio: minWidth ? 16 / 9 : undefined };
	const view = render(<ImageCropper {...props} src="/initial.png" />);
	await load(width, height);
	const original = { ...controller.getCrop()! };
	onCropCommit.mockClear();
	view.rerender(
		<ImageCropper
			{...props}
			src="/replacement.png"
			onCropChange={(_, details) => {
				if (details.reason === "image-load") details.cancel();
			}}
		/>,
	);
	await load(next, height);
	await drag(handle, horizontal ? [-45, -18, 0] : offset ? [-18, offset, 0] : [-18, 0], pointerType, horizontal);
	expect(controller.getCrop()).toEqual(original);
	expect(onCropCommit).not.toHaveBeenCalled();
	const button = screen.getByRole("button");
	expect(button).toHaveProperty("disabled", true);
	fireEvent.click(button);
	await act(settle);
	expect(onCrop).not.toHaveBeenCalled();
	await drag(handle, [-45], pointerType, horizontal);
	expect(controller.getCrop()).not.toEqual(original);
	expect(onCropCommit).toHaveBeenCalledOnce();
	expect(button).toHaveProperty("disabled", false);
});
