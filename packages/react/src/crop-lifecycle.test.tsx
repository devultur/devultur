// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperImage, ImageCropperSelection, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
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
