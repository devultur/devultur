// @vitest-environment jsdom
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";
import {
	ImageCropperConfirm,
	ImageCropperImage,
	ImageCropperViewport,
	ImageCropper as PartsRoot,
} from "./parts/image-cropper";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn() }));
const src = "https://images.example/cover.png";
const baked = new File(["crop"], "crop.png", { type: "image/png" });

beforeEach(() => {
	vi.mocked(cropImage).mockResolvedValue(baked);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.mocked(cropImage).mockReset();
});

async function load() {
	const image = screen.getByRole("img");
	Object.defineProperties(image, {
		naturalWidth: { value: 800, configurable: true },
		naturalHeight: { value: 600, configurable: true },
	});
	fireEvent.load(image);
	await act(settle);
}
async function confirm(name = "Crop image") {
	fireEvent.click(screen.getByRole("button", { name }));
	await act(settle);
}

it.each(["File", "Blob", "URL"])("preserves defaultCrop through the first %s load", async (kind) => {
	class LocalURL extends URL {
		static createObjectURL = vi.fn(() => "blob:photo");
		static revokeObjectURL = vi.fn();
	}
	vi.stubGlobal("URL", LocalURL);
	const source = kind === "URL" ? src : kind === "File" ? baked : new Blob(["photo"], { type: "image/png" });
	const controller = createImageCropperController();
	const initial = { x: 11, y: 22, width: 200, height: 200 };
	render(
		<StrictMode>
			<ImageCropper src={source} defaultCrop={initial} controller={controller} aspectRatio={1} />
		</StrictMode>,
	);
	await load();
	expect(controller.getCrop()).toMatchObject(initial);
	await confirm();
	expect(cropImage).toHaveBeenCalledWith(
		source,
		expect.objectContaining(initial),
		expect.objectContaining({ width: 200, height: 200 }),
	);
});

it("restores English descriptions immediately when localized labels are removed", async () => {
	const view = render(<ImageCropper src={src} labels={{ describeCrop: () => "Recorte" }} />);
	await load();
	expect(screen.getAllByRole("slider").map((part) => part.getAttribute("aria-valuetext"))).toEqual(
		Array(9).fill("Recorte"),
	);
	view.rerender(<ImageCropper src={src} />);
	expect(screen.getAllByRole("slider").map((part) => part.getAttribute("aria-valuetext"))).toEqual([
		"640 by 480 pixels, at 80, 60",
		...Array(8).fill("640 by 480 pixels"),
	]);
});

it.each(["initial", "replacement"])("disables confirmation after cancelling the %s selection", async (phase) => {
	const onCrop = vi.fn();
	const controller = createImageCropperController();
	const cancel: ImageCropperProps["onCropChange"] = (_, details) => {
		if (details.reason === "image-load") details.cancel();
	};
	const view = render(
		<ImageCropper
			src={src}
			controller={controller}
			onCrop={onCrop}
			onCropChange={phase === "initial" ? cancel : undefined}
		/>,
	);
	await load();
	if (phase === "replacement") {
		expect(screen.getByRole("button")).toHaveProperty("disabled", false);
		view.rerender(
			<ImageCropper controller={controller} src="/another.png" onCrop={onCrop} onCropChange={cancel} aspectRatio={1} />,
		);
		await load();
	}
	expect(screen.getByRole("button")).toHaveProperty("disabled", true);
	await confirm();
	expect(cropImage).not.toHaveBeenCalled();
	expect(onCrop).not.toHaveBeenCalled();
	view.rerender(<ImageCropper controller={controller} src="/third.png" onCrop={onCrop} aspectRatio={2} />);
	await load();
	await confirm();
	expect(onCrop).toHaveBeenCalledWith(baked);
});

it("exports one cropper and server-renders its childless box and frame layouts", () => {
	expect(ImageCropper).toBe(PartsRoot);
	const box = renderToString(<ImageCropper src={src} />);
	expect(box.match(/data-slot="image-cropper-handle"/g)).toHaveLength(8);
	expect(box).toContain('data-slot="image-cropper-grid"');
	expect(box).toContain('data-slot="image-cropper-confirm"');
	expect(box).not.toContain('data-slot="image-cropper-zoom"');
	const frame = renderToString(<ImageCropper src={src} mode="frame" maxZoom={3} />);
	expect(frame).toContain('data-slot="image-cropper-zoom"');
	expect(frame).not.toContain('data-slot="image-cropper-handle"');
});

it("shows a CORS image and bakes the default box using the root settings", async () => {
	const onCrop = vi.fn();
	const props: ImageCropperProps = { src, aspectRatio: 1, outputFormat: "png", quality: 0.61, maxWidth: 144, onCrop };
	render(
		<StrictMode>
			<ImageCropper {...props} />
		</StrictMode>,
	);
	expect(screen.getByRole("img").getAttribute("crossorigin")).toBe("anonymous");
	expect(screen.getByRole("button")).toHaveProperty("disabled", true);
	await load();
	expect(screen.getAllByRole("slider")).toHaveLength(9);
	await confirm();
	expect(cropImage).toHaveBeenCalledWith(
		src,
		expect.objectContaining({ width: 480, height: 480 }),
		expect.objectContaining({ type: "image/png", width: 144, height: 144, quality: 0.61 }),
	);
	expect(onCrop).toHaveBeenCalledWith(baked);
});

it("uses a frame, localized labels and the busy state until onCrop settles", async () => {
	let finish = () => {};
	const onCrop = vi.fn(
		() =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	render(
		<ImageCropper
			src={src}
			aspectRatio={1}
			mode="frame"
			maxZoom={3}
			onCrop={onCrop}
			labels={{ image: "Foto", selection: "Recorte", zoom: "Acercar", confirm: "Guardar", processing: "Guardando…" }}
		/>,
	);
	await load();
	expect(screen.getByRole("img", { name: "Foto" })).toBeTruthy();
	expect(screen.getByRole("slider", { name: "Acercar" })).toHaveProperty("max", "3");
	expect(screen.getByRole("slider", { name: "Recorte" })).toBeTruthy();
	await confirm("Guardar");
	const busy = screen.getByRole("button", { name: "Guardando…" });
	expect(busy.getAttribute("aria-busy")).toBe("true");
	fireEvent.click(busy);
	expect(onCrop).toHaveBeenCalledTimes(1);
	await act(finish);
	await act(settle);
	expect(screen.getByRole("button", { name: "Guardar" }).hasAttribute("aria-busy")).toBe(false);
});

it("lets a custom confirm override only the options it supplies", async () => {
	const rootCrop = vi.fn();
	const ownCrop = vi.fn();
	render(
		<ImageCropper src={src} onCrop={rootCrop} outputFormat="jpeg" maxWidth={256} quality={0.9}>
			<ImageCropperViewport>
				<ImageCropperImage alt="Cover" />
			</ImageCropperViewport>
			<ImageCropperConfirm onCrop={ownCrop} quality={0} outputFormat="png">
				Save
			</ImageCropperConfirm>
		</ImageCropper>,
	);
	await load();
	expect(screen.getAllByRole("button")).toHaveLength(1);
	await confirm("Save");
	expect(cropImage).toHaveBeenCalledWith(
		src,
		expect.anything(),
		expect.objectContaining({ type: "image/png", quality: 0, width: 256 }),
	);
	expect(ownCrop).toHaveBeenCalledWith(baked);
	expect(rootCrop).not.toHaveBeenCalled();
});

it("fits the turned selection to the photo and still enforces the requested width", async () => {
	const controller = createImageCropperController();
	const onReject = vi.fn();
	const onCrop = vi.fn();
	render(
		<ImageCropper
			src={src}
			controller={controller}
			aspectRatio={16 / 9}
			minWidth={640}
			onReject={onReject}
			onCrop={onCrop}
		/>,
	);
	await load();
	const area = screen.getByRole("slider", { name: "Crop" });
	fireEvent.keyDown(area, { key: "r" });
	await act(settle);
	expect(controller.getCrop()).toMatchObject({ rotation: 90, width: 600, height: 338, x: 0 });
	for (const part of screen.getAllByRole("slider")) {
		const now = Number(part.getAttribute("aria-valuenow"));
		expect(now).toBeGreaterThanOrEqual(Number(part.getAttribute("aria-valuemin")));
		expect(now).toBeLessThanOrEqual(Number(part.getAttribute("aria-valuemax")));
	}
	await confirm();
	expect(onReject).toHaveBeenCalledWith("too_small");
	expect(onCrop).not.toHaveBeenCalled();
	expect(cropImage).not.toHaveBeenCalled();
	await act(async () => {
		controller.rotate(-1);
	});
	await act(async () => {
		controller.setZoom(3);
	});
	expect(controller.getCrop()).toMatchObject({ rotation: 0, width: 640, height: 360 });
	await confirm();
	expect(onCrop).toHaveBeenCalledWith(baked);
});

it("rejects a controlled selection beyond the image even if it meets minWidth", async () => {
	const onReject = vi.fn();
	render(
		<ImageCropper
			src={src}
			minWidth={640}
			crop={{ x: 0, y: 0, width: 640, height: 360, rotation: 90 }}
			onReject={onReject}
		/>,
	);
	await load();
	await confirm();
	expect(onReject).toHaveBeenCalledWith("too_small");
	expect(cropImage).not.toHaveBeenCalled();
});

it("routes rejections and failures to the root with no successful crop", async () => {
	const onCrop = vi.fn(),
		onReject = vi.fn(),
		onError = vi.fn();
	const props = { src, onCrop, onReject, onError };
	const view = render(<ImageCropper {...props} minWidth={1000} />);
	await load();
	await confirm();
	expect(onReject).toHaveBeenCalledWith("too_small");
	expect(cropImage).not.toHaveBeenCalled();
	view.rerender(<ImageCropper {...props} />);
	const failure = Error("Could not encode");
	vi.mocked(cropImage).mockRejectedValueOnce(failure);
	await confirm();
	expect(onError).toHaveBeenCalledWith(failure);
	expect(onCrop).not.toHaveBeenCalled();
});
