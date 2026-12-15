// @vitest-environment jsdom
import { createRef, StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";
import {
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "./parts/image-cropper";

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

function range(handle: Element) {
	return ["aria-valuemin", "aria-valuenow", "aria-valuemax"].map((name) => handle.getAttribute(name));
}

it.each(["default", "custom"])("keeps the %s handle range valid across moves after a turn", async (layout) => {
	const ref = createRef<HTMLDivElement>();
	const view = render(
		<StrictMode>
			<ImageCropper src="/wide.png" aspectRatio={16 / 9} minWidth={1280}>
				{layout === "custom" ? (
					<ImageCropperViewport>
						<ImageCropperImage alt="Cover" />
						<ImageCropperSelection aria-label="Crop" />
						<ImageCropperHandle ref={ref} position="e" aria-label="Right edge" render={<span />} />
						<ImageCropperHandle position="n" aria-label="Top edge" />
					</ImageCropperViewport>
				) : undefined}
			</ImageCropper>
		</StrictMode>,
	);
	await load(1600, 900);
	const selection = screen.getByRole("slider", { name: "Crop" });
	const right = screen.getByRole("slider", { name: "Right edge" });
	const top = screen.getByRole("slider", { name: "Top edge" });
	if (layout === "custom") expect(ref.current).toBe(right);
	for (const key of ["r", "ArrowDown", "ArrowUp", "ArrowDown"]) {
		fireEvent.keyDown(selection, { key });
		await act(settle);
		expect(range(right)).toEqual(["900", "900", "900"]);
		expect(range(top)).toEqual(["506", "506", "1600"]);
	}
	fireEvent.keyDown(selection, { key: "r" });
	await act(settle);
	expect(range(right)[0]).toBe("1280");
	view.unmount();
	expect(ref.current).toBeNull();
});

it("keeps a cancelled free selection disabled when the image is shorter than minHeight", async () => {
	const onCrop = vi.fn();
	const onCropCommit = vi.fn();
	const props: ImageCropperProps = { minHeight: 640, onCrop, onCropCommit };
	const view = render(<ImageCropper src="/first.png" {...props} />);
	await load(800, 600);
	onCropCommit.mockClear();
	view.rerender(
		<ImageCropper
			src="/next.png"
			{...props}
			onCropChange={(_, details) => {
				if (details.reason === "image-load") details.cancel();
			}}
		/>,
	);
	await load(810, 600);
	const button = screen.getByRole("button");
	expect(button).toHaveProperty("disabled", true);
	fireEvent.keyDown(screen.getByRole("slider", { name: "Bottom edge" }), { key: "ArrowUp" });
	await act(settle);
	expect(button).toHaveProperty("disabled", true);
	fireEvent.click(button);
	await act(settle);
	expect(onCropCommit).not.toHaveBeenCalled();
	expect(onCrop).not.toHaveBeenCalled();
});

describe.each([
	{ width: 1000, height: 600, original: { x: 72, y: 59, width: 856, height: 482 } },
	{ width: 1200, height: 900, original: { x: 60, y: 146, width: 1080, height: 608 } },
])("half-pixel minimum on a $width×$height photo", ({ width, height, original }) => {
	it.each([
		["Top edge", "ArrowDown"],
		["Bottom edge", "ArrowUp"],
		["Left edge", "ArrowRight"],
		["Right edge", "ArrowLeft"],
		["Top left corner", "ArrowDown"],
		["Top right corner", "ArrowDown"],
		["Bottom left corner", "ArrowUp"],
		["Bottom right corner", "ArrowUp"],
	])("ignores a rounded resize from %s but accepts moving the same box", async (edge, key) => {
		const controller = createImageCropperController();
		const onCrop = vi.fn();
		const onCropCommit = vi.fn();
		const onCropChange = vi.fn<NonNullable<ImageCropperProps["onCropChange"]>>((_, details) => {
			if (details.reason === "image-load") details.cancel();
		});
		const props = { controller, aspectRatio: 16 / 9, minWidth: original.width, onCrop, onCropCommit };
		const view = render(<ImageCropper src="/first.png" {...props} />);
		await load(width, height);
		expect(controller.getCrop()).toMatchObject(original);
		onCropCommit.mockClear();
		view.rerender(<ImageCropper src="/second.png" {...props} onCropChange={onCropChange} />);
		await load(width + 10, height);
		expect(onCropChange).toHaveBeenCalledOnce();
		onCropChange.mockClear();
		const button = screen.getByRole("button");
		expect(button).toHaveProperty("disabled", true);
		fireEvent.keyDown(screen.getByRole("slider", { name: edge }), { key });
		await act(settle);
		expect(controller.getCrop()).toMatchObject(original);
		expect(onCropChange).not.toHaveBeenCalled();
		expect(onCropCommit).not.toHaveBeenCalled();
		expect(button).toHaveProperty("disabled", true);
		fireEvent.click(button);
		await act(settle);
		expect(onCrop).not.toHaveBeenCalled();
		fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowDown" });
		await act(settle);
		expect(controller.getCrop()).toMatchObject({ ...original, y: original.y + 1 });
		expect(onCropChange).toHaveBeenCalledOnce();
		expect(onCropCommit).toHaveBeenCalledOnce();
		expect(button).toHaveProperty("disabled", false);
	});
});

describe.each([
	{ width: 1000, height: 600, minWidth: 856 },
	{ width: 1200, height: 900, minWidth: 1080 },
])("dragging after cancelling a $width×$height photo replacement", ({ width, height, minWidth }) => {
	it.each([
		"pointercancel",
		"Escape",
		"return",
		"exact",
		"horizontal",
		"commit",
	])("handles %s without accepting a transient crop", async (end) => {
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
		const controller = createImageCropperController();
		const onCropCommit = vi.fn();
		const onCrop = vi.fn();
		const props = {
			controller,
			onCropCommit,
			onCrop,
			aspectRatio: 16 / 9,
			minWidth,
		};
		const view = render(<ImageCropper src="/original.png" {...props} />);
		await load(width, height);
		const original = { ...controller.getCrop()! };
		onCropCommit.mockClear();
		view.rerender(
			<ImageCropper
				src="/replacement.png"
				{...props}
				onCropChange={(_, details) => {
					if (details.reason === "image-load") details.cancel();
				}}
			/>,
		);
		await load(width + 10, height);
		const top = screen.getByRole("slider", { name: "Top edge" });
		const button = screen.getByRole("button");
		expect(button).toHaveProperty("disabled", true);
		const pointer = {
			pointerId: 1,
			pointerType: "mouse",
			isPrimary: true,
			button: 0,
			buttons: 1,
			clientX: 500,
			clientY: 100,
		};
		fireEvent.pointerDown(top, pointer);
		fireEvent.pointerMove(document, end === "horizontal" ? { ...pointer, clientX: 518 } : { ...pointer, clientY: 82 });
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
		const preview = controller.getCrop()!;
		if (end !== "horizontal") expect(preview.width).toBeGreaterThan(original.width);
		expect(button).toHaveProperty("disabled", true);
		expect(onCropCommit).not.toHaveBeenCalled();
		if (end === "pointercancel") fireEvent.pointerCancel(document, pointer);
		if (end === "Escape") fireEvent.keyDown(document, { key: "Escape" });
		if (end === "exact") fireEvent.pointerMove(document, pointer);
		if (end === "return") fireEvent.pointerMove(document, { ...pointer, clientY: 118 });
		fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
		await act(settle);
		if (end === "commit") {
			expect(onCropCommit).toHaveBeenCalledOnce();
			expect(controller.getCrop()).toEqual(preview);
			expect(button).toHaveProperty("disabled", false);
			return;
		}
		expect(controller.getCrop()).toEqual(original);
		expect(onCropCommit).not.toHaveBeenCalled();
		expect(button).toHaveProperty("disabled", true);
		fireEvent.click(button);
		await act(settle);
		expect(onCrop).not.toHaveBeenCalled();
	});
});

it.each([
	"pointercancel",
	"Escape",
])("does not modify a published crop on %s with a smaller replacement", async (end) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const onCropCommit = vi.fn();
	const view = render(<ImageCropper controller={controller} src="/first.png" onCropCommit={onCropCommit} />);
	await load(1000, 600);
	const published = onCropCommit.mock.calls[0]![0];
	const saved = { ...published };
	expect(saved).toMatchObject({ x: 100, y: 60, width: 800, height: 480 });
	if (end === "Escape") Object.freeze(published);
	view.rerender(
		<ImageCropper
			controller={controller}
			src="/smaller.png"
			onCropCommit={onCropCommit}
			onCropChange={(_, details) => {
				if (details.reason === "image-load") details.cancel();
			}}
		/>,
	);
	await load(880, 600);
	const pointer = {
		pointerId: 1,
		pointerType: "mouse",
		isPrimary: true,
		button: 0,
		buttons: 1,
		clientX: 500,
		clientY: 100,
	};
	fireEvent.pointerDown(screen.getByRole("slider", { name: "Top edge" }), pointer);
	fireEvent.pointerMove(document, { ...pointer, clientY: 82 });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
	expect(controller.getCrop()!.height).toBeGreaterThan(saved.height);
	if (end === "Escape") fireEvent.keyDown(document, { key: "Escape" });
	else fireEvent.pointerCancel(document, pointer);
	fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
	await act(settle);
	expect(published).toEqual(saved);
	expect(controller.getCrop()).toEqual(saved);
	expect(onCropCommit).toHaveBeenCalledOnce();
	expect(screen.getByRole("button")).toHaveProperty("disabled", true);
});
