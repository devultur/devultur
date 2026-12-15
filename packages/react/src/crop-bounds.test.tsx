// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["photo"], "photo.webp")) }));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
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

it.each([
	[1200, 900],
	[800, 600],
])("allows cancelling a %ix%i replacement without committing the old crop", async (width, height) => {
	const log: string[] = [];
	let shouldCancel = false;
	const onCropChange: ImageCropperProps["onCropChange"] = (crop, details) => {
		log.push(`change ${details.reason} ${crop.width}`);
		if (shouldCancel) details.cancel();
	};
	const onCropCommit: ImageCropperProps["onCropCommit"] = (crop, details) =>
		log.push(`commit ${details.reason} ${crop.width}`);
	const props = { onCropChange, onCropCommit };
	const view = render(<ImageCropper src="/a.png" {...props} />);
	await load(800, 600);
	shouldCancel = true;
	view.rerender(<ImageCropper src="/b.png" {...props} />);
	await load(width, height);
	expect(log).toEqual(["change image-load 640", "commit image-load 640", `change image-load ${width * 0.8}`]);
	expect(screen.getByRole("button")).toHaveProperty("disabled", true);
	fireEvent.click(screen.getByRole("button"));
	expect(cropImage).not.toHaveBeenCalled();
	shouldCancel = false;
	view.rerender(<ImageCropper src="/c.png" {...props} />);
	await load(800, 600);
	expect(log.slice(-2)).toEqual(["change image-load 640", "commit image-load 640"]);
	expect(screen.getByRole("button")).toHaveProperty("disabled", false);
});

it.each([
	{ width: 1600, height: 900, aspectRatio: 16 / 9, minWidth: 1280, turnedWidth: 900, turnedHeight: 506 },
	{ width: 800, height: 600, aspectRatio: undefined, minWidth: 550, turnedWidth: 550, turnedHeight: 640 },
])("keeps the rotated selection and handle ranges reachable at minWidth $minWidth", async ({
	width,
	height,
	aspectRatio,
	minWidth,
	turnedWidth,
	turnedHeight,
}) => {
	const controller = createImageCropperController();
	const onReject = vi.fn();
	render(
		<ImageCropper
			src="/test.png"
			controller={controller}
			aspectRatio={aspectRatio}
			minWidth={minWidth}
			onReject={onReject}
		/>,
	);
	await load(width, height);
	fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "r" });
	await act(settle);
	const region = { width: turnedWidth, height: turnedHeight, rotation: 90 };
	expect(controller.getCrop()).toMatchObject(region);
	for (const handle of screen.getAllByRole("slider")) {
		const value = Number(handle.getAttribute("aria-valuenow"));
		expect(value).toBeGreaterThanOrEqual(Number(handle.getAttribute("aria-valuemin")));
		expect(value).toBeLessThanOrEqual(Number(handle.getAttribute("aria-valuemax")));
	}
	fireEvent.click(screen.getByRole("button"));
	await act(settle);
	if (minWidth > turnedWidth) {
		expect(onReject).toHaveBeenCalledWith("too_small");
		expect(cropImage).not.toHaveBeenCalled();
		return;
	}
	expect(onReject).not.toHaveBeenCalled();
	expect(cropImage).toHaveBeenCalledWith("/test.png", expect.objectContaining(region), expect.anything());
});
