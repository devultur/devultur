// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle, ImageCropperSelection as SdkSelection } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";
import {
	ImageCropperConfirm,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "./parts/image-cropper";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["crop"], "photo.png")) }));

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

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

async function loadPhoto(width = 1000) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, {
		naturalWidth: { value: width, configurable: true },
		naturalHeight: { value: 600, configurable: true },
	});
	fireEvent.load(image);
	await act(settle);
}

async function expectOriginalExport() {
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/first.png", expect.objectContaining({ x: 100 }), expect.anything());
}

async function move(clientX: number) {
	fireEvent.pointerMove(document, { ...pointer, clientX });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

async function pressHandle(source: string) {
	const Handle = source === "SDK" ? SdkHandle : ImageCropperHandle;
	const controller = createImageCropperController();
	const commits = vi.fn();
	render(
		<ImageCropper src="/first.png" controller={controller} onCropCommit={commits}>
			<ImageCropperViewport onPointerDown={() => controller.setCrop({ ...controller.getCrop()!, x: 120 })}>
				<ImageCropperImage alt="Photo" />
				<ImageCropperSelection aria-label="Crop" />
				<Handle position="n" />
			</ImageCropperViewport>
			<ImageCropperConfirm>Save</ImageCropperConfirm>
		</ImageCropper>,
	);
	await loadPhoto();
	const origin = Object.freeze(controller.getCrop()!);
	expect(origin.x).toBe(100);
	fireEvent.pointerDown(screen.getByRole("slider", { name: "Top edge" }), pointer);
	expect(controller.getCrop()?.x).toBe(120);
	return { controller, commits, origin };
}

it.each(
	["SDK", "Devultur"].flatMap((source) =>
		["root", "viewport"].flatMap((ancestor) =>
			["return", "Escape", "pointercancel"].map((end) => ({ source, ancestor, end })),
		),
	),
)("preserves the $source origin on $end after a $ancestor edit", async ({ source, ancestor, end }) => {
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
	await loadPhoto();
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
	await expectOriginalExport();
});

it.each(
	["SDK", "Devultur"].flatMap((source) => ["parallel", "coalesced", "keyboard"].map((path) => ({ source, path }))),
)("restores the $source top handle origin on a $path return after a viewport edit", async ({ source, path }) => {
	const { controller, commits, origin } = await pressHandle(source);
	if (path === "keyboard") {
		fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowRight" });
		expect(controller.getCrop()?.x).toBe(121);
	}
	commits.mockClear();
	if (path === "coalesced") fireEvent.pointerMove(document, { ...pointer, clientX: 455 });
	else await move(455);
	await move(500);
	fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
	await act(settle);
	expect(controller.getCrop()).toEqual(origin);
	expect(commits).not.toHaveBeenCalled();
	await expectOriginalExport();
});

it.each(
	["Devultur", "SDK"].flatMap((source) =>
		["separate", "coalesced", "interleaved"].map((frames) => ({ source, frames })),
	),
)("applies the $source handle resize with $frames moves after a keyboard edit", async ({ source, frames }) => {
	const { controller, commits, origin } = await pressHandle(source);
	if (frames === "interleaved") fireEvent.pointerMove(document, { ...pointer, clientX: 470 });
	fireEvent.keyDown(screen.getByRole("slider", { name: "Top edge" }), { key: "ArrowUp" });
	const resized = { ...origin, y: 59, height: 481 };
	expect(controller.getCrop()).toEqual({ ...resized, x: 120 });
	commits.mockClear();
	if (frames === "separate") await move(470);
	else if (frames === "coalesced") fireEvent.pointerMove(document, { ...pointer, clientX: 470 });
	const last = { ...pointer, clientX: 455, clientY: 99 };
	fireEvent.pointerMove(document, last);
	fireEvent.pointerUp(document, { ...last, buttons: 0 });
	await act(settle);
	expect(controller.getCrop()).toEqual(resized);
	expect(commits).toHaveBeenCalledOnce();
	expect(commits).toHaveBeenCalledWith(resized, expect.objectContaining({ reason: "drag" }));
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith(
		"/first.png",
		expect.objectContaining({ x: 100, y: 59, height: 481 }),
		expect.anything(),
	);
});

it.each(
	["SDK", "Devultur"].flatMap((source) =>
		[
			"parallel",
			"key",
			"return",
			"Escape",
			"pointercancel",
			"resize",
			"reject return",
			"reject once",
			"move Escape",
			"move cancel",
			"mid-drag key",
		].map((end) => ({ source, end })),
	),
)("keeps the smaller photo's accepted crop after $source $end", async ({ source, end }) => {
	const controller = createImageCropperController();
	const Handle = source === "SDK" ? SdkHandle : ImageCropperHandle;
	const commits = vi.fn();
	const onReject = vi.fn();
	const rejected = vi.fn();
	const renderPhoto = (src: string) => (
		<ImageCropper
			src={src}
			controller={controller}
			aspectRatio={5 / 3}
			onCropCommit={commits}
			onReject={onReject}
			onCropChange={(crop, details) => {
				if (src === "/small.png" && details.reason === "image-load") details.cancel();
				if ((end === "reject return" || end === "reject once") && details.reason === "drag" && crop.x === 40) {
					rejected(crop);
					if (rejected.mock.calls.length === 1) details.cancel();
				}
			}}
		>
			<ImageCropperViewport onPointerDown={() => controller.setCrop({ ...controller.getCrop()!, x: 40 })}>
				<ImageCropperImage alt="Photo" />
				<ImageCropperSelection aria-label="Crop" />
				<Handle position="n" />
			</ImageCropperViewport>
			<ImageCropperConfirm>Save</ImageCropperConfirm>
		</ImageCropper>
	);
	const view = render(renderPhoto("/first.png"));
	await loadPhoto();
	const original = Object.freeze(controller.getCrop()!);
	view.rerender(renderPhoto("/small.png"));
	await loadPhoto(880);
	const handle = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(end.startsWith("move") ? screen.getByRole("slider", { name: "Crop" }) : handle, pointer);
	if (end === "key") fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowRight" });
	const accepted = Object.freeze(controller.getCrop()!);
	expect(accepted.x).toBe(end === "key" ? 41 : 40);
	commits.mockClear();
	if (end.startsWith("move")) {
		await move(440);
		if (end === "move Escape") fireEvent.keyDown(document, { key: "Escape" });
		else fireEvent.pointerCancel(document, pointer);
	} else if (end === "parallel" || end === "key") await move(455);
	else {
		fireEvent.pointerMove(document, { ...pointer, clientY: end === "reject once" ? 140 : 82 });
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
		expect(controller.getCrop()).not.toEqual(accepted);
		if (end === "mid-drag key") {
			fireEvent.keyDown(handle, { key: "ArrowDown" });
			fireEvent.pointerMove(document, { ...pointer, clientY: 92 });
			await act(async () => {
				await new Promise(requestAnimationFrame);
			});
		}
		if (["return", "reject return", "reject once", "mid-drag key"].includes(end)) await move(500);
		if (end === "Escape") fireEvent.keyDown(document, { key: "Escape" });
		if (end === "pointercancel") fireEvent.pointerCancel(document, pointer);
	}
	fireEvent.pointerUp(document, { ...pointer, buttons: 0 });
	await act(settle);
	expect(original.x).toBe(100);
	if (end === "mid-drag key") {
		expect(commits).toHaveBeenCalledOnce();
		const keyed = commits.mock.calls[0]![0];
		expect(controller.getCrop()).toEqual(keyed);
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await act(settle);
		expect(cropImage).toHaveBeenCalledWith(
			"/small.png",
			expect.objectContaining({ x: keyed.x, width: keyed.width }),
			expect.anything(),
		);
		return;
	}
	if (["resize", "reject return", "reject once"].includes(end)) {
		const crop = controller.getCrop()!;
		expect(rejected).toHaveBeenCalledTimes(end === "resize" ? 0 : 1);
		expect(crop.x + crop.width).toBeLessThanOrEqual(880);
		expect(crop).not.toEqual(accepted);
		expect(commits).toHaveBeenCalledOnce();
		expect(commits).toHaveBeenCalledWith(crop, expect.objectContaining({ reason: "drag" }));
		return;
	}
	expect(controller.getCrop()).toEqual(accepted);
	expect(commits).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await act(settle);
	expect(onReject).not.toHaveBeenCalled();
	expect(cropImage).toHaveBeenCalledWith(
		"/small.png",
		expect.objectContaining({ x: accepted.x, width: 800 }),
		expect.anything(),
	);
});
