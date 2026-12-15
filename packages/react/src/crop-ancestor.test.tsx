// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperSelection as SdkSelection } from "@ui-sdk/react/image-cropper";
import { afterEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";
import {
	ImageCropperConfirm,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "./parts/image-cropper";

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

async function move(clientX: number) {
	fireEvent.pointerMove(document, { ...pointer, clientX });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

it.each(
	["SDK", "Devultur"].flatMap((source) =>
		["root", "viewport"].flatMap((ancestor) =>
			["return", "Escape", "pointercancel"].map((end) => ({ source, ancestor, end })),
		),
	),
)("preserves the $source origin on $end after a $ancestor edit", async ({ source, ancestor, end }) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const Selection = source === "SDK" ? SdkSelection : ImageCropperSelection;
	const commits = vi.fn();
	const handlePress = () => controller.setCrop({ ...controller.getCrop()!, x: 120 });
	render(
		<ImageCropper
			src="/first.png"
			controller={controller}
			onCropCommit={commits}
			onPointerDown={ancestor === "root" ? handlePress : undefined}
			render={({ children, ...props }) => (
				<div {...props}>
					<ImageCropperViewport onPointerDown={ancestor === "viewport" ? handlePress : undefined}>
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
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const origin = Object.freeze(controller.getCrop()!);
	expect(origin.x).toBe(100);
	fireEvent.pointerDown(screen.getByRole("slider", { name: "Crop" }), pointer);
	expect(controller.getCrop()?.x).toBe(120);
	commits.mockClear();
	await move(455);
	expect(controller.getCrop()?.x).toBe(55);
	if (end === "return") await move(500);
	if (end === "Escape") fireEvent.keyDown(document, { key: "Escape" });
	if (end === "pointercancel") fireEvent.pointerCancel(document, pointer);
	fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
	await act(settle);
	expect(controller.getCrop()).toEqual(origin);
	expect(commits).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/first.png", expect.objectContaining({ x: 100 }), expect.anything());
});
