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
	{ width: 800, height: 601, aspectRatio: 16 / 9, minWidth: 640, turnedWidth: 601, turnedHeight: 338 },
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

it.each([
	{ aspectRatio: 16 / 9, height: 601 },
	{ aspectRatio: undefined, height: 601 },
	{ aspectRatio: undefined, height: 600 },
])("restores the setCrop origin at height $height and ratio $aspectRatio", async ({ aspectRatio, height }) => {
	const controller = createImageCropperController();
	render(<ImageCropper src="/wide.png" controller={controller} aspectRatio={aspectRatio} minWidth={640} />);
	await load(800, height);
	fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "r" });
	await act(settle);
	expect(controller.getCrop()).toMatchObject({ rotation: 90, width: height });
	await act(async () => {
		controller.setCrop({ x: 100, y: 100, width: 320, height: 180, rotation: 0 });
	});
	const expected = { x: 100, y: 100, width: 640, height: aspectRatio ? 360 : 180, rotation: 0 };
	expect(controller.getCrop()).toMatchObject(expected);
	expect(screen.getByRole("slider", { name: "Left edge" }).getAttribute("aria-valuemin")).toBe("640");
	fireEvent.click(screen.getByRole("button"));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/wide.png", expect.objectContaining(expected), expect.anything());
});

it.each([
	{ width: 818, ratio: 16 / 9, minimum: 655 },
	{ width: 799, ratio: 3, minimum: 640 },
])("respects a replacement's new minimum of $minimum even if its pixels match the previous photo", async ({
	width,
	ratio,
	minimum,
}) => {
	const controller = createImageCropperController();
	const proposals: number[] = [];
	const commits: number[] = [];
	const props: ImageCropperProps = {
		controller,
		aspectRatio: ratio,
		onCropChange: (crop) => proposals.push(crop.width),
		onCropCommit: (crop) => commits.push(crop.width),
	};
	const view = render(<ImageCropper src="/first.png" minWidth={320} {...props} />);
	await load(width, 600);
	const previous = controller.getCrop();
	view.rerender(<ImageCropper src="/next.png" minWidth={minimum} {...props} />);
	await load(width, 600);
	expect(proposals).toEqual([Math.round(width * 0.8), minimum]);
	expect(commits).toEqual(proposals);
	expect(previous?.width).toBe(Math.round(width * 0.8));
	expect(controller.getCrop()?.width).toBe(minimum);
	fireEvent.click(screen.getByRole("button"));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith(
		"/next.png",
		expect.objectContaining({ width: minimum }),
		expect.objectContaining({ width: minimum }),
	);
});

it.each([
	[400, 300],
	[800, 600],
])("accepts a nested alternative during a cancelled %ix%i image load", async (width, height) => {
	const controller = createImageCropperController();
	const alternative = { x: 11, y: 22, width: 160, height: 160 };
	const commits: string[] = [];
	const view = render(<ImageCropper controller={controller} src="/a.png" />);
	await load(800, 600);
	view.rerender(
		<ImageCropper
			controller={controller}
			src="/b.png"
			onCropChange={(_, details) => {
				if (details.reason !== "image-load") return;
				details.cancel();
				expect(controller.setCrop(alternative)).toBe(true);
			}}
			onCropCommit={(crop, details) => commits.push(`${details.reason}:${crop.width}`)}
		/>,
	);
	await load(width, height);
	expect(commits).toEqual(["imperative:160"]);
	expect(controller.getCrop()).toMatchObject(alternative);
	expect(screen.getByRole("button")).toHaveProperty("disabled", false);
	fireEvent.click(screen.getByRole("button"));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/b.png", expect.objectContaining(alternative), expect.anything());
});

it.each([
	"Left edge",
	"Right edge",
])("keeps %s fixed at the minimum, including after cancelling a load", async (edge) => {
	const controller = createImageCropperController();
	const onCropCommit = vi.fn();
	const props = { controller, aspectRatio: 16 / 9, minWidth: 854, onCropCommit };
	const view = render(<ImageCropper src="/first.png" {...props} />);
	await load(1000, 600);
	const original = { x: 73, y: 60, width: 854, height: 480 };
	expect(controller.getCrop()).toMatchObject(original);
	expect(onCropCommit).toHaveBeenCalledOnce();
	onCropCommit.mockClear();
	async function shrink() {
		const handle = screen.getByRole("slider", { name: edge });
		for (let step = 0; step < 4; step++) {
			fireEvent.keyDown(handle, { key: edge === "Left edge" ? "ArrowRight" : "ArrowLeft" });
			await act(settle);
		}
		expect(controller.getCrop()).toMatchObject(original);
		expect(onCropCommit).not.toHaveBeenCalled();
	}
	await shrink();
	view.rerender(
		<ImageCropper
			src="/second.png"
			{...props}
			onCropChange={(_, details) => {
				if (details.reason === "image-load") details.cancel();
			}}
		/>,
	);
	await load(1010, 600);
	const confirm = screen.getByRole("button");
	expect(confirm).toHaveProperty("disabled", true);
	await shrink();
	expect(confirm).toHaveProperty("disabled", true);
	fireEvent.click(confirm);
	expect(cropImage).not.toHaveBeenCalled();
	// A real change still accepts a new crop for this photo.
	fireEvent.keyDown(screen.getByRole("slider", { name: "Right edge" }), { key: "ArrowRight" });
	await act(settle);
	expect(controller.getCrop()?.width).toBe(855);
	expect(onCropCommit).toHaveBeenCalledOnce();
	expect(confirm).toHaveProperty("disabled", false);
	fireEvent.click(confirm);
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/second.png", expect.objectContaining({ width: 855 }), expect.anything());
});

it.each([
	{ edge: "Left edge", key: "ArrowRight", y: 0 },
	{ edge: "Right edge", key: "ArrowLeft", y: 0 },
	{ edge: "Left edge", key: "ArrowRight", y: 120 },
	{ edge: "Right edge", key: "ArrowLeft", y: 120 },
])("ignores a blocked $edge resize at y=$y after cancellation", async ({ edge, key, y }) => {
	const controller = createImageCropperController();
	const onCropCommit = vi.fn();
	const onCropChange = vi.fn<NonNullable<ImageCropperProps["onCropChange"]>>((_, details) => {
		if (details.reason === "image-load") details.cancel();
	});
	const props = { controller, aspectRatio: 16 / 9, minWidth: 854, onCropCommit };
	const view = render(<ImageCropper src="/first.png" {...props} />);
	await load(1000, 600);
	const original = { x: 73, y, width: 854, height: 480 };
	await act(async () => {
		controller.setCrop(original);
	});
	expect(controller.getCrop()).toMatchObject(original);
	onCropCommit.mockClear();
	view.rerender(<ImageCropper src="/second.png" {...props} onCropChange={onCropChange} />);
	await load(1010, 600);
	const button = screen.getByRole("button");
	expect(button).toHaveProperty("disabled", true);
	expect(onCropChange).toHaveBeenCalledOnce();
	onCropChange.mockClear();
	fireEvent.keyDown(screen.getByRole("slider", { name: edge }), { key });
	await act(settle);
	expect(controller.getCrop()).toMatchObject(original);
	expect(button).toHaveProperty("disabled", true);
	expect(onCropChange).not.toHaveBeenCalled();
	expect(onCropCommit).not.toHaveBeenCalled();
	fireEvent.click(button);
	expect(cropImage).not.toHaveBeenCalled();
	// Moving the whole selection keeps its dimensions but is a genuine edit.
	fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowRight" });
	await act(settle);
	expect(onCropCommit).toHaveBeenCalledOnce();
	expect(button).toHaveProperty("disabled", false);
	fireEvent.click(button);
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith(
		"/second.png",
		expect.objectContaining({ ...original, x: 74 }),
		expect.anything(),
	);
});
