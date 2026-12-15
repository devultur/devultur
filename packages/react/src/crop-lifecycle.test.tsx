// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle, ImageCropperSelection as SdkSelection } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";
import {
	ImageCropperConfirm,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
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

async function load(width = 1000) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, {
		naturalWidth: { value: width, configurable: true },
		naturalHeight: { value: 600, configurable: true },
	});
	fireEvent.load(image);
	await act(settle);
}
const pointer = {
	pointerId: 1,
	pointerType: "mouse",
	isPrimary: true,
	button: 0,
	buttons: 1,
	clientX: 500,
	clientY: 100,
};
async function move(offset: number) {
	fireEvent.pointerMove(document, { ...pointer, clientX: pointer.clientX + offset });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

it.each(["mutable", "frozen"])("keeps a %s published selection intact when unmounting during a drag", async (kind) => {
	const controller = createImageCropperController();
	const onCropCommit = vi.fn();
	const props = { controller, onCropCommit };
	const view = render(<ImageCropper src="/first.png" {...props} />);
	await load();
	const published = onCropCommit.mock.calls[0]![0];
	const original = { ...published };
	if (kind === "frozen") Object.freeze(published);
	view.rerender(
		<ImageCropper
			src="/small.png"
			{...props}
			onCropChange={(_, details) => {
				if (details.reason === "image-load") details.cancel();
			}}
		/>,
	);
	await load(880);
	fireEvent.pointerDown(screen.getByRole("slider", { name: "Crop" }), pointer);
	await move(-45);
	expect(controller.getCrop()?.x).toBe(55);
	view.unmount();
	await act(settle);
	expect(published).toEqual(original);
	expect(onCropCommit).toHaveBeenCalledOnce();
});

it.each(["return", "Escape", "pointercancel"])("uses the crop set in onPointerDown for %s", async (end) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	const handlePress = vi.fn(() => controller.setCrop({ ...controller.getCrop()!, x: 120 }));
	render(
		<ImageCropper src="/first.png" controller={controller} onCropCommit={commits}>
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
				<ImageCropperSelection aria-label="Crop" onPointerDown={handlePress} />
			</ImageCropperViewport>
		</ImageCropper>,
	);
	await load();
	fireEvent.pointerDown(screen.getByRole("slider", { name: "Crop" }), pointer);
	expect(handlePress).toHaveBeenCalledOnce();
	const start = Object.freeze(controller.getCrop()!);
	expect(start.x).toBe(120);
	commits.mockClear();
	await move(-45);
	expect(controller.getCrop()?.x).toBe(75);
	if (end === "return") await move(0);
	if (end === "Escape") fireEvent.keyDown(document, { key: "Escape" });
	if (end === "pointercancel") fireEvent.pointerCancel(document, pointer);
	fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
	await act(settle);
	expect(controller.getCrop()).toEqual(start);
	expect(commits).not.toHaveBeenCalled();
});

it.each(["selection", "handle"])("restores a mixed SDK %s after editing before the threshold", async (part) => {
	const controller = createImageCropperController();
	const onCropCommit = vi.fn();
	const capture = vi.fn();
	const renderPhoto = (src: string) => (
		<ImageCropper
			src={src}
			controller={controller}
			onCropCommit={onCropCommit}
			onPointerDownCapture={capture}
			onCropChange={(_, details) => {
				if (src === "/replacement.png" && details.reason === "image-load") details.cancel();
			}}
		>
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
				<SdkSelection aria-label="Crop" />
				<SdkHandle position="n" />
			</ImageCropperViewport>
		</ImageCropper>
	);
	const view = render(renderPhoto("/first.png"));
	await load();
	const published = onCropCommit.mock.calls[0]![0];
	const saved = { ...published };
	if (part === "selection") Object.freeze(published);
	if (part === "handle") {
		view.rerender(renderPhoto("/replacement.png"));
		await load(880);
	}
	const target = screen.getByRole("slider", { name: part === "selection" ? "Crop" : "Top edge" });
	fireEvent.pointerDown(target, pointer);
	expect(capture).toHaveBeenCalledOnce();
	fireEvent.keyDown(target, { key: "ArrowUp" });
	await act(settle);
	const keyed = controller.getCrop();
	expect(keyed).not.toEqual(saved);
	onCropCommit.mockClear();
	fireEvent.pointerMove(document, { ...pointer, clientY: 82 });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
	expect(controller.getCrop()?.y).toBeLessThan(59);
	fireEvent.keyDown(document, { key: "Escape" });
	fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
	await act(settle);
	expect(published).toEqual(saved);
	// Only the handle case replaced the photo. Its old crop exceeds the new width.
	expect(controller.getCrop()).toEqual(part === "handle" ? keyed : saved);
	expect(onCropCommit).not.toHaveBeenCalled();
});

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["crop"], "photo.png")) }));
it.each([
	"Devultur",
	"SDK",
])("exports the original %s selection after Escape in a root render function", async (source) => {
	const Selection = source === "SDK" ? SdkSelection : ImageCropperSelection;
	const controller = createImageCropperController();
	const onCrop = vi.fn();
	const commits = vi.fn();
	render(
		<ImageCropper
			src="/first.png"
			controller={controller}
			onCropCommit={commits}
			onCrop={onCrop}
			render={({ children, ...props }) => (
				<div {...props}>
					<ImageCropperViewport>
						<ImageCropperImage alt="Photo" />
						<Selection aria-label="Crop" />
					</ImageCropperViewport>
					{children}
				</div>
			)}
		>
			<ImageCropperConfirm>Save</ImageCropperConfirm>
		</ImageCropper>,
	);
	await load();
	const published = Object.freeze(commits.mock.calls[0]![0]);
	expect(published.x).toBe(100);
	const selection = screen.getByRole("slider", { name: "Crop" });
	fireEvent.pointerDown(selection, pointer);
	fireEvent.keyDown(selection, { key: "ArrowRight" });
	await act(settle);
	expect(controller.getCrop()?.x).toBe(101);
	commits.mockClear();
	await move(-45);
	expect(controller.getCrop()?.x).toBe(55);
	fireEvent.keyDown(document, { key: "Escape" });
	fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
	await act(settle);
	expect(controller.getCrop()).toEqual(published);
	expect(commits).not.toHaveBeenCalled();
	const save = screen.getByRole("button", { name: "Save" });
	fireEvent.pointerDown(save, pointer);
	fireEvent.pointerUp(save, { ...pointer, buttons: 0 });
	fireEvent.click(save);
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith(
		"/first.png",
		expect.objectContaining({ x: 100, y: 60, width: 800, height: 480 }),
		expect.anything(),
	);
	expect(onCrop).toHaveBeenCalledOnce();
});

describe.each([
	{ source: "Devultur", slot: "children" },
	{ source: "Devultur", slot: "render" },
	{ source: "SDK", slot: "children" },
	{ source: "SDK", slot: "render" },
])("$source selection in $slot", ({ source, slot }) => {
	it.each(["return", "Escape", "stop propagation"])("keeps the handler's selection on %s", async (end) => {
		const Selection = source === "SDK" ? SdkSelection : ImageCropperSelection;
		const controller = createImageCropperController();
		const onCrop = vi.fn();
		const commits = vi.fn();
		const handlePress = vi.fn((event: React.PointerEvent) => {
			if (end === "stop propagation") event.stopPropagation();
			controller.setCrop({ ...controller.getCrop()!, x: 120 });
		});
		const viewport = (
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
				<Selection aria-label="Crop" onPointerDown={handlePress} />
			</ImageCropperViewport>
		);
		render(
			<ImageCropper
				src="/first.png"
				controller={controller}
				onCropCommit={commits}
				onCrop={onCrop}
				render={
					slot === "render"
						? ({ children, ...props }) => (
								<div {...props}>
									{viewport}
									{children}
								</div>
							)
						: undefined
				}
			>
				{slot === "children" && viewport}
				<ImageCropperConfirm>Save</ImageCropperConfirm>
			</ImageCropper>,
		);
		await load();
		const selection = screen.getByRole("slider", { name: "Crop" });
		fireEvent.pointerDown(selection, pointer);
		expect(handlePress).toHaveBeenCalledOnce();
		const published = Object.freeze(controller.getCrop()!);
		expect(published.x).toBe(120);
		if (end !== "return") {
			fireEvent.keyDown(selection, { key: "ArrowRight" });
			await act(settle);
			expect(controller.getCrop()?.x).toBe(121);
		}
		commits.mockClear();
		await move(-45);
		expect(controller.getCrop()?.x).toBe(75);
		if (end === "return") await move(0);
		else fireEvent.keyDown(document, { key: "Escape" });
		fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
		await act(settle);
		expect(controller.getCrop()).toEqual(published);
		expect(commits).not.toHaveBeenCalled();
		const save = screen.getByRole("button", { name: "Save" });
		fireEvent.pointerDown(save, pointer);
		fireEvent.pointerUp(save, { ...pointer, buttons: 0 });
		fireEvent.click(save);
		await act(settle);
		expect(cropImage).toHaveBeenCalledWith(
			"/first.png",
			expect.objectContaining({ x: 120, y: 60, width: 800, height: 480 }),
			expect.anything(),
		);
		expect(onCrop).toHaveBeenCalledOnce();
	});
});
