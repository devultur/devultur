// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CropUpload, type CropUploadProps } from "./crop-upload";
import { cropUploadLabels } from "./locales/es";

const { upload, bake, reset } = vi.hoisted(() => ({ upload: vi.fn(), bake: vi.fn(), reset: vi.fn() }));
vi.mock("./use-media-upload", () => ({
	useMediaUpload: ({ onComplete }: CropUploadProps) => ({
		upload: async (file: File) => {
			const media = await upload(file);
			if (media) onComplete?.(media);
			return media;
		},
		reset,
		cancel: vi.fn(),
		state: { phase: "idle" },
	}),
}));
vi.mock("../../primitives/src/image-cropper/bake", async (original) => ({
	...(await original<Record<string, unknown>>()),
	bakeCroppedImage: bake,
}));

const original = new File(["photo"], "photo.png", { type: "image/png" });
const baked = new File(["baked"], "photo.webp", { type: "image/webp" });
beforeEach(() => {
	class LocalURL extends URL {
		static createObjectURL = vi.fn(() => "blob:photo");
		static revokeObjectURL = vi.fn();
	}
	vi.stubGlobal("URL", LocalURL);
	bake.mockResolvedValue(baked);
	upload.mockResolvedValue(null);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

async function pick(props: Partial<CropUploadProps> = {}) {
	const view = render(
		<CropUpload aspectRatio={1} {...props}>
			{({ pickFile, reset }) => (
				<>
					<button type="button" onClick={pickFile}>
						Pick
					</button>
					<button type="button" onClick={reset}>
						Reset
					</button>
				</>
			)}
		</CropUpload>,
	);
	const input = view.container.querySelector("input[type=file]")!;
	const click = vi.spyOn(input as HTMLInputElement, "click");
	fireEvent.click(screen.getByRole("button", { name: "Pick" }));
	expect(click).toHaveBeenCalledOnce();
	fireEvent.change(input, { target: { files: [original] } });
	const image = await screen.findByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await waitFor(() =>
		expect(view.container.querySelector("[data-slot=image-cropper-confirm]")).toHaveProperty("disabled", false),
	);
	return view;
}

it("restores the English crop description without moving the selection", async () => {
	const view = await pick({ labels: cropUploadLabels });
	expect(screen.getByRole("slider", { name: "Recorte" }).getAttribute("aria-valuetext")).toContain("600 por 600");
	view.rerender(<CropUpload aspectRatio={1} />);
	expect(screen.getByRole("slider", { name: "Crop" }).getAttribute("aria-valuetext")).toBe(
		"600 by 600 pixels, at 100, 0",
	);
});

it("keeps an impossible minimum after a change of aspect ratio", async () => {
	const onReject = vi.fn();
	const view = await pick({ minWidth: 1000, onReject });
	view.rerender(<CropUpload aspectRatio={16 / 9} minWidth={1000} onReject={onReject} />);
	await act(async () => {});
	fireEvent.click(screen.getByRole("button", { name: "Crop and upload" }));
	expect(onReject).toHaveBeenCalledWith("too_small");
	expect(bake).not.toHaveBeenCalled();
	expect(upload).not.toHaveBeenCalled();
});

it("keeps frame zoom and passes the baked file to the upload lifecycle", async () => {
	await pick({ labels: cropUploadLabels, maxWidth: 320, quality: 0.6, outputFormat: "webp", className: "editor" });
	expect(screen.getByRole("group", { name: "Imagen para recortar" }).classList.contains("editor")).toBe(true);
	expect(screen.getByRole("slider", { name: "Zoom" })).toHaveProperty("max", "3");
	expect(screen.getByRole("slider", { name: "Recorte" }).getAttribute("aria-valuetext")).toContain("600 por 600");
	fireEvent.click(screen.getByRole("button", { name: "Recortar y subir" }));
	await waitFor(() => expect(upload).toHaveBeenCalledWith(baked));
	expect(bake).toHaveBeenCalledWith(
		original,
		expect.objectContaining({ width: 600, height: 600 }),
		expect.objectContaining({ outputFormat: "webp", maxWidth: 320, quality: 0.6 }),
	);
	expect(upload).toHaveBeenCalledTimes(1);
	expect(screen.queryByRole("img")).toBeNull();
});

it.each(["Cancel", "Reset"])("discards the file on %s", async (action) => {
	await pick();
	fireEvent.click(screen.getByRole("button", { name: action }));
	expect(screen.queryByRole("img")).toBeNull();
	expect(bake).not.toHaveBeenCalled();
	expect(upload).not.toHaveBeenCalled();
	expect(reset).toHaveBeenCalledTimes(action === "Reset" ? 1 : 0);
});

it("drops an unfinished crop when the user cancels before upload", async () => {
	let finish = () => {};
	bake.mockReturnValueOnce(
		new Promise<File>((resolve) => {
			finish = () => resolve(baked);
		}),
	);
	await pick();
	fireEvent.click(screen.getByRole("button", { name: "Crop and upload" }));
	await screen.findByRole("button", { name: /Processing/ });
	fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
	await act(async () => finish());
	expect(upload).not.toHaveBeenCalled();
	expect(screen.queryByRole("img")).toBeNull();
});

it("never uploads a rotated crop wider than the available pixels", async () => {
	const onReject = vi.fn();
	await pick({ minWidth: 700, onReject });
	fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "r" });
	fireEvent.click(screen.getByRole("button", { name: "Crop and upload" }));
	await waitFor(() => expect(onReject).toHaveBeenCalledWith("too_small"));
	expect(bake).not.toHaveBeenCalled();
	expect(upload).not.toHaveBeenCalled();
});

it("rejects small sources before encoding", async () => {
	const onReject = vi.fn();
	await pick({ minWidth: 1000, onReject });
	fireEvent.click(screen.getByRole("button", { name: "Crop and upload" }));
	await waitFor(() => expect(onReject).toHaveBeenCalledWith("too_small"));
	expect(bake).not.toHaveBeenCalled();
	expect(upload).not.toHaveBeenCalled();
});

it.each(["throw", "reject"])("reports a completion failure once after a successful upload (%s)", async (kind) => {
	const failure = Error("Could not save the media reference");
	const onError = vi.fn();
	const onComplete = vi.fn(() => {
		if (kind === "throw") throw failure;
		return Promise.reject(failure);
	});
	const media = { id: "uploaded" };
	upload.mockResolvedValueOnce(media);
	await pick({ onComplete, onError });
	fireEvent.click(screen.getByRole("button", { name: "Crop and upload" }));
	await waitFor(() => expect(onError).toHaveBeenCalledWith(failure));
	expect(onComplete).toHaveBeenCalledWith(media);
	expect(onError).toHaveBeenCalledTimes(1);
	expect(upload).toHaveBeenCalledTimes(1);
});

it("keeps the crop available after a failed bake", async () => {
	const onError = vi.fn();
	const failure = Error("Failed to encode");
	bake.mockRejectedValueOnce(failure);
	await pick({ onError });
	fireEvent.click(screen.getByRole("button", { name: "Crop and upload" }));
	await waitFor(() => expect(onError).toHaveBeenCalledWith(failure));
	expect(upload).not.toHaveBeenCalled();
	expect(screen.getByRole("img")).toBeTruthy();
});
