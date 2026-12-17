// @vitest-environment jsdom
// The image cropper parts: the picked file shown and let go, the confirm baking what the cropper holds (turned, or
// turned down), and an agent cropping and confirming. Drawing and encoding are the browser's: ui-sdk's `cropImage` is
// a stub here, checked in a browser.

import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../agent";
import {
	type ImageCrop,
	ImageCropper,
	ImageCropperConfirm,
	type ImageCropperConfirmProps,
	ImageCropperHandle,
	ImageCropperImage,
	type ImageCropperProps,
	ImageCropperRotate,
	ImageCropperSelection,
	ImageCropperViewport,
} from "./image-cropper";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn() }));

const photo = new File(["jpeg"], "photo.jpg", { type: "image/jpeg" });
const sizes = new WeakMap<HTMLImageElement, { width: number; height: number }>();
let imageSize = { width: 800, height: 600 };
let objectUrls: string[];

beforeEach(() => {
	objectUrls = [];
	vi.stubGlobal(
		"URL",
		Object.assign(URL, {
			createObjectURL: vi.fn((blob: Blob) => {
				const url = `blob:${(blob as File).name ?? "blob"}-${objectUrls.length}`;
				objectUrls.push(url);
				return url;
			}),
			revokeObjectURL: vi.fn(),
		}),
	);
	for (const side of ["width", "height"] as const) {
		const key = side === "width" ? "naturalWidth" : "naturalHeight";
		Object.defineProperty(HTMLImageElement.prototype, key, {
			configurable: true,
			get(this: HTMLImageElement) {
				return sizes.get(this)?.[side] ?? 0;
			},
		});
	}
	// Named as ui-sdk names it: after a file, with the extension of what it wrote.
	vi.mocked(cropImage).mockImplementation(async (image, _crop, options) => {
		const extension = options?.type?.split("/")[1] ?? "png";
		const base = image instanceof File ? image.name.replace(/\.[^.]*$/, "") : "image";
		return new File(["baked"], `${base}.${extension}`, { type: options?.type ?? "image/png" });
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.mocked(cropImage).mockReset();
	imageSize = { width: 800, height: 600 };
});

// The image arriving, as a browser would load it.
async function loadImage() {
	const image = document.querySelector("[data-slot='image-cropper-image']") as HTMLImageElement;
	await act(async () => {
		sizes.set(image, imageSize);
		image.dispatchEvent(new Event("load"));
		await settle();
	});
	return image;
}

type CropperProps = Partial<ImageCropperProps> & Pick<ImageCropperConfirmProps, "onCrop" | "onReject" | "onError">;

function Cropper({ onCrop, onReject, onError, ...rest }: CropperProps) {
	return (
		<ImageCropper aria-label="Cover photo" src={photo} aspectRatio={16 / 9} {...rest}>
			<ImageCropperViewport>
				<ImageCropperImage alt="Your cover photo" />
				<ImageCropperSelection />
			</ImageCropperViewport>
			<ImageCropperRotate>Rotate</ImageCropperRotate>
			<ImageCropperConfirm onCrop={onCrop} onReject={onReject} onError={onError}>
				Save cover
			</ImageCropperConfirm>
		</ImageCropper>
	);
}

const confirmButton = () => screen.getByRole("button", { name: "Save cover" });
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("the image cropper parts", () => {
	it("shows the picked file, and lets its URL go once another file or nothing is shown", async () => {
		const other = new File(["png"], "other.png", { type: "image/png" });
		const view = render(<Cropper />);
		await settle();
		const image = () => document.querySelector("[data-slot='image-cropper-image']")?.getAttribute("src");
		expect(image()).toBe("blob:photo.jpg-0");

		view.rerender(<Cropper src={other} />);
		await settle();
		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo.jpg-0");
		expect(image()).toBe("blob:other.png-1");

		view.unmount();
		expect(URL.revokeObjectURL).toHaveBeenLastCalledWith("blob:other.png-1");
	});

	it("can't confirm until the image loads, then bakes the crop the cropper shows", async () => {
		const onCrop = vi.fn();
		render(<Cropper onCrop={onCrop} />);
		await settle();
		expect(confirmButton()).toHaveProperty("disabled", true);

		await loadImage();
		expect(confirmButton()).toHaveProperty("disabled", false);
		await act(async () => fireEvent.click(confirmButton()));
		await pause();

		// Four fifths of the largest 16:9 crop of 800×600, in the middle.
		const crop = { x: 80, y: 120, width: 640, height: 360, rotation: 0, flipX: false, flipY: false };
		expect(cropImage).toHaveBeenCalledWith(photo, crop, expect.objectContaining({ width: 640 }));
		expect(onCrop).toHaveBeenCalledWith(expect.objectContaining({ name: "photo.webp", type: "image/webp" }));
	});

	it("bakes the image turned and shaped, as the cropper shows it", async () => {
		render(<Cropper shape="circle" />);
		await loadImage();
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Rotate" })));
		await act(async () => fireEvent.click(confirmButton()));
		await pause();

		expect(cropImage).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ rotation: 90 }),
			expect.objectContaining({ shape: "circle" }),
		);
	});

	it("turns down an image narrower than minWidth, which no crop could fill", async () => {
		imageSize = { width: 300, height: 200 };
		const onReject = vi.fn();
		const onCrop = vi.fn();
		render(<Cropper minWidth={400} onReject={onReject} onCrop={onCrop} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();

		expect(onReject).toHaveBeenCalledWith("too_small");
		expect([cropImage, onCrop].map((fn) => vi.mocked(fn).mock.calls.length)).toEqual([0, 0]);
	});

	it("bakes what it shows, a URL or a file, as src turns from one to the other", async () => {
		const shownSrc = () => document.querySelector("[data-slot='image-cropper-image']")?.getAttribute("src");
		const view = render(<Cropper src="https://cdn.example.com/cover.jpg" />);
		await settle();
		expect(shownSrc()).toBe("https://cdn.example.com/cover.jpg");
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(cropImage).toHaveBeenLastCalledWith(
			"https://cdn.example.com/cover.jpg",
			expect.anything(),
			expect.anything(),
		);

		view.rerender(<Cropper src={photo} />);
		await settle();
		expect(shownSrc()).toBe("blob:photo.jpg-0");
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(cropImage).toHaveBeenLastCalledWith(photo, expect.anything(), expect.anything());

		view.rerender(<Cropper src="https://cdn.example.com/cover.jpg" />);
		await settle();
		expect(shownSrc()).toBe("https://cdn.example.com/cover.jpg");
		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo.jpg-0");
	});

	it("hands a failed bake to onError, and stays disabled when told to", async () => {
		vi.mocked(cropImage).mockRejectedValue(new Error("decode failed"));
		const errors: Error[] = [];
		const view = render(
			<ImageCropper aria-label="Cover photo" src={photo}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Your cover photo" />
					<ImageCropperSelection />
				</ImageCropperViewport>
				<ImageCropperConfirm onError={(error: Error) => errors.push(error)}>Save cover</ImageCropperConfirm>
			</ImageCropper>,
		);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(errors.map((error) => error.message)).toEqual(["decode failed"]);
		expect(confirmButton().hasAttribute("data-error")).toBe(true);

		// Another image: the error was the first one's.
		const other = new File(["png"], "other.png", { type: "image/png" });
		view.rerender(
			<ImageCropper aria-label="Cover photo" src={other}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Your cover photo" />
					<ImageCropperSelection />
				</ImageCropperViewport>
				<ImageCropperConfirm onError={(error: Error) => errors.push(error)}>Save cover</ImageCropperConfirm>
			</ImageCropper>,
		);
		await settle();
		expect(confirmButton().hasAttribute("data-error")).toBe(false);

		view.rerender(
			<ImageCropper aria-label="Cover photo" src={photo}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Your cover photo" />
					<ImageCropperSelection />
				</ImageCropperViewport>
				<ImageCropperConfirm disabled>Save cover</ImageCropperConfirm>
			</ImageCropper>,
		);
		await settle();
		expect(confirmButton()).toHaveProperty("disabled", true);
		expect(confirmButton().hasAttribute("data-disabled")).toBe(true);
	});

	it("stays busy while the upload onCrop starts runs, so the crop isn't uploaded twice", async () => {
		let finishUpload: () => void = () => {};
		const onCrop = vi.fn(() => new Promise<void>((resolve) => (finishUpload = resolve)));
		render(<Cropper onCrop={onCrop} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(onCrop).toHaveBeenCalledTimes(1);
		expect(confirmButton().getAttribute("aria-busy")).toBe("true");
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(cropImage).toHaveBeenCalledTimes(1);

		await act(async () => finishUpload());
		await pause();
		expect(confirmButton().hasAttribute("aria-busy")).toBe(false);
	});

	it("keeps baking another image busy when the old image's upload ends meanwhile", async () => {
		const bakes: ((file: File) => void)[] = [];
		vi.mocked(cropImage).mockImplementation(() => new Promise((finish) => bakes.push(finish)));
		let finishUpload: () => void = () => {};
		const onCrop = vi.fn(() => new Promise<void>((resolve) => (finishUpload = resolve)));
		const other = new File(["png"], "other.png", { type: "image/png" });
		const view = render(<Cropper onCrop={onCrop} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await act(async () => bakes[0]?.(new File(["baked"], "photo.webp", { type: "image/webp" })));
		await pause();
		expect(onCrop).toHaveBeenCalledTimes(1);

		view.rerender(<Cropper src={other} onCrop={onCrop} />);
		await settle();
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(confirmButton().getAttribute("aria-busy")).toBe("true");
		await act(async () => finishUpload());
		await pause();
		expect(confirmButton().getAttribute("aria-busy")).toBe("true");
	});

	it("hands the old image's failed upload to onError once it shows another image, leaving that one's state", async () => {
		let failUpload: (error: Error) => void = () => {};
		const onCrop = vi.fn(() => new Promise<void>((_resolve, reject) => (failUpload = reject)));
		const onError = vi.fn();
		const other = new File(["png"], "other.png", { type: "image/png" });
		const view = render(<Cropper onCrop={onCrop} onError={onError} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(onCrop).toHaveBeenCalledTimes(1);

		view.rerender(<Cropper src={other} onCrop={onCrop} onError={onError} />);
		await settle();
		await loadImage();
		const failure = new Error("upload failed");
		await act(async () => failUpload(failure));
		await pause();
		expect(onError).toHaveBeenCalledWith(failure);
		expect(confirmButton().hasAttribute("data-error")).toBe(false);
		expect(confirmButton().hasAttribute("aria-busy")).toBe(false);
	});

	it("sends the old image's failed upload where uncaught errors go when there's no onError to hear it", async () => {
		const reported = vi.fn();
		vi.stubGlobal("reportError", reported);
		let failUpload: (error: Error) => void = () => {};
		const onCrop = vi.fn(() => new Promise<void>((_resolve, reject) => (failUpload = reject)));
		const other = new File(["png"], "other.png", { type: "image/png" });
		const view = render(<Cropper onCrop={onCrop} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();

		view.rerender(<Cropper src={other} onCrop={onCrop} />);
		await settle();
		const failure = new Error("upload failed");
		await act(async () => failUpload(failure));
		await pause();
		expect(reported).toHaveBeenCalledWith(failure);
		expect(confirmButton().hasAttribute("data-error")).toBe(false);
	});

	it("still drops the newer image's bake for a third image after an older bake ended meanwhile", async () => {
		const bakes: ((file: File) => void)[] = [];
		vi.mocked(cropImage).mockImplementation(() => new Promise((finish) => bakes.push(finish)));
		const onCrop = vi.fn();
		const [second, third] = ["second.png", "third.png"].map((name) => new File(["png"], name, { type: "image/png" }));
		const view = render(<Cropper onCrop={onCrop} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		view.rerender(<Cropper src={second} onCrop={onCrop} />);
		await settle();
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await act(async () => bakes[0]?.(new File(["baked"], "photo.webp", { type: "image/webp" })));
		await pause();

		view.rerender(<Cropper src={third} onCrop={onCrop} />);
		await settle();
		await act(async () => bakes[1]?.(new File(["baked"], "second.webp", { type: "image/webp" })));
		await pause();
		expect(onCrop).not.toHaveBeenCalled();
	});

	it("gives its children the error the button shows, gone once another image shows", async () => {
		vi.mocked(cropImage).mockRejectedValue(new Error("decode failed"));
		const other = new File(["png"], "other.png", { type: "image/png" });
		const label = (state: { error: Error | undefined }) => (state.error ? `Failed: ${state.error.message}` : "Save");
		const cropper = (src: File) => (
			<ImageCropper aria-label="Cover photo" src={src}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Your cover photo" />
					<ImageCropperSelection />
				</ImageCropperViewport>
				<ImageCropperConfirm onError={() => {}}>{label}</ImageCropperConfirm>
			</ImageCropper>
		);
		const view = render(cropper(photo));
		await loadImage();
		await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
		await pause();
		expect(screen.getByRole("button", { name: "Failed: decode failed" })).toBeTruthy();

		view.rerender(cropper(other));
		await settle();
		expect(screen.getByRole("button", { name: "Save" }).hasAttribute("data-error")).toBe(false);
	});

	it("hands the file over when its render swaps the button's node while it bakes", async () => {
		let finish: (file: File) => void = () => {};
		vi.mocked(cropImage).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
		const onCrop = vi.fn();
		render(
			<ImageCropper aria-label="Cover photo" src={photo}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Your cover photo" />
					<ImageCropperSelection />
				</ImageCropperViewport>
				<ImageCropperConfirm
					onCrop={onCrop}
					render={(props, state) =>
						state.pending ? (
							<span>
								<button {...props} />
							</span>
						) : (
							<button {...props} />
						)
					}
				>
					Save cover
				</ImageCropperConfirm>
			</ImageCropper>,
		);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(confirmButton().parentElement?.tagName).toBe("SPAN");
		await act(async () => finish(new File(["baked"], "photo.webp", { type: "image/webp" })));
		await pause();
		expect(onCrop).toHaveBeenCalledTimes(1);
	});

	it("hands the file over when a hidden <Activity> holds the cropper while it bakes", async () => {
		let finish: (file: File) => void = () => {};
		vi.mocked(cropImage).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
		const onCrop = vi.fn();
		const tree = (mode: "visible" | "hidden") => (
			<React.Activity mode={mode}>
				<Cropper onCrop={onCrop} />
			</React.Activity>
		);
		const view = render(tree("visible"));
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();

		view.rerender(tree("hidden"));
		await pause();
		await act(async () => finish(new File(["baked"], "photo.webp", { type: "image/webp" })));
		await pause();
		expect(onCrop).toHaveBeenCalledTimes(1);
	});

	it("hands the file to the onCrop of the latest render, even one that came while it baked", async () => {
		let finish: (file: File) => void = () => {};
		vi.mocked(cropImage).mockImplementation(() => new Promise((resolve) => (finish = resolve)));
		const first = vi.fn();
		const latest = vi.fn();
		const view = render(<Cropper onCrop={first} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(confirmButton().getAttribute("aria-busy")).toBe("true");

		view.rerender(<Cropper onCrop={latest} />);
		await act(async () => finish(new File(["baked"], "image.webp", { type: "image/webp" })));
		await pause();
		expect([first.mock.calls.length, latest.mock.calls.length]).toEqual([0, 1]);
	});

	it.each([
		"ends",
		"fails",
	] as const)("drops a bake that %s once it shows another image, and bakes that one right away", async (outcome) => {
		const bakes: { finish: (file: File) => void; fail: (error: Error) => void }[] = [];
		vi.mocked(cropImage).mockImplementation(() => new Promise((finish, fail) => bakes.push({ finish, fail })));
		const onCrop = vi.fn();
		const onError = vi.fn();
		const other = new File(["png"], "other.png", { type: "image/png" });
		const view = render(<Cropper onCrop={onCrop} onError={onError} />);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(confirmButton().getAttribute("aria-busy")).toBe("true");

		view.rerender(<Cropper src={other} onCrop={onCrop} onError={onError} />);
		await settle();
		expect(confirmButton().hasAttribute("aria-busy")).toBe(false);
		await act(async () =>
			outcome === "ends"
				? bakes[0]?.finish(new File(["baked"], "photo.webp", { type: "image/webp" }))
				: bakes[0]?.fail(new Error("decode failed")),
		);
		await pause();
		expect(confirmButton().hasAttribute("data-error")).toBe(false);

		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(cropImage).toHaveBeenLastCalledWith(other, expect.anything(), expect.anything());
		await act(async () => bakes[1]?.finish(new File(["baked"], "other.webp", { type: "image/webp" })));
		await pause();
		expect(onCrop.mock.calls.map(([file]) => file.name)).toEqual(["other.webp"]);
		expect(onError).not.toHaveBeenCalled();
	});

	it("works in StrictMode: the image shown keeps its URL, and the confirm bakes it", async () => {
		const onCrop = vi.fn();
		render(
			<React.StrictMode>
				<Cropper onCrop={onCrop} />
			</React.StrictMode>,
		);
		await settle();
		const shownSrc = document.querySelector("[data-slot='image-cropper-image']")?.getAttribute("src");
		expect(vi.mocked(URL.revokeObjectURL).mock.calls.flat()).not.toContain(shownSrc);
		await loadImage();
		await act(async () => fireEvent.click(confirmButton()));
		await pause();
		expect(onCrop).toHaveBeenCalledTimes(1);
	});

	it("doesn't render the confirm again for every step the crop takes", async () => {
		const renders = vi.fn();
		render(
			<ImageCropper aria-label="Cover photo" src={photo} aspectRatio={16 / 9}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Your cover photo" />
					<ImageCropperSelection />
				</ImageCropperViewport>
				<React.Profiler id="confirm" onRender={renders}>
					<ImageCropperConfirm>Save cover</ImageCropperConfirm>
				</React.Profiler>
			</ImageCropper>,
		);
		await loadImage();
		const selection = screen.getByRole("slider", { name: "Crop" });
		const before = renders.mock.calls.length;
		for (let step = 0; step < 5; step++) {
			await act(async () => fireEvent.keyDown(selection, { key: "ArrowRight" }));
		}
		expect(selection.getAttribute("aria-valuetext")).toContain("at 85,");
		expect(renders.mock.calls.length - before).toBeLessThanOrEqual(1);
	});

	it("takes what a page in another language calls its parts, what it says they are, and how big", async () => {
		function SpanishCropper() {
			const [crop, setCrop] = React.useState<ImageCrop>();
			const size = crop && `${crop.width} por ${crop.height} píxeles`;
			return (
				<ImageCropper aria-label="Foto de portada" src={photo} aspectRatio={16 / 9} onCropCommit={setCrop}>
					<ImageCropperViewport>
						<ImageCropperImage alt="Tu foto de portada" />
						<ImageCropperSelection
							aria-label="Recorte"
							aria-roledescription="área de recorte"
							aria-valuetext={crop && `${size}, en ${crop.x}, ${crop.y}`}
						/>
						<ImageCropperHandle
							position="se"
							aria-label="Esquina inferior derecha"
							aria-roledescription="control de tamaño"
							aria-valuetext={size}
						/>
					</ImageCropperViewport>
					<ImageCropperConfirm>Guardar portada</ImageCropperConfirm>
				</ImageCropper>
			);
		}
		render(<SpanishCropper />);
		await loadImage();
		const selection = screen.getByRole("slider", { name: "Recorte" });
		const handle = document.querySelector("[data-slot='image-cropper-handle']");
		expect(selection.getAttribute("aria-valuetext")).toBe("640 por 360 píxeles, en 80, 120");
		await act(async () => fireEvent.keyDown(selection, { key: "ArrowRight" }));

		expect(selection.getAttribute("aria-roledescription")).toBe("área de recorte");
		expect(selection.getAttribute("aria-valuetext")).toBe("640 por 360 píxeles, en 81, 120");
		expect(handle?.getAttribute("aria-label")).toBe("Esquina inferior derecha");
		expect(handle?.getAttribute("aria-roledescription")).toBe("control de tamaño");
		expect(handle?.getAttribute("aria-valuetext")).toBe("640 por 360 píxeles");
	});

	it("tells where the confirm goes when it's outside a cropper", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		expect(() => render(<ImageCropperConfirm>Save</ImageCropperConfirm>)).toThrow(
			"ImageCropperConfirm must be used inside <ImageCropper> from @devultur/react/image-cropper.",
		);
	});
});

describe("the image cropper with an agent", () => {
	it.each([
		["turned down", "narrower than minWidth (400)"],
		["failed", "decode failed"],
	] as const)("tells an agent a confirm %s, even when the page then resets the picked file", async (how, heard) => {
		imageSize = { width: 300, height: 200 };
		if (how === "failed") vi.mocked(cropImage).mockRejectedValue(new Error("decode failed"));
		const agent = createAgent();
		function Picker() {
			const [picked, setPicked] = React.useState<File | null>(photo);
			const reset = () => setPicked(null);
			return (
				<ImageCropper
					aria-label="Cover photo"
					src={picked ?? "https://cdn.example.com/cover.jpg"}
					minWidth={how === "turned down" ? 400 : undefined}
				>
					<ImageCropperViewport>
						<ImageCropperImage alt="Your cover photo" />
						<ImageCropperSelection />
					</ImageCropperViewport>
					<ImageCropperConfirm onReject={reset} onError={reset}>
						Save cover
					</ImageCropperConfirm>
				</ImageCropper>
			);
		}
		render(<Picker />);
		await loadImage();
		const confirm = agent.snapshot().find((entry) => entry.component === "image-cropper-confirm");
		const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
		environment.IS_REACT_ACT_ENVIRONMENT = false;
		const result = await agent.act({ steps: [{ ref: confirm?.ref ?? "", action: "confirm" }] }).finally(() => {
			environment.IS_REACT_ACT_ENVIRONMENT = true;
		});

		expect(result).toMatchObject({ ok: false });
		expect(JSON.stringify(result)).toContain(heard);
		expect(document.querySelector("[data-slot='image-cropper-image']")?.getAttribute("src")).toBe(
			"https://cdn.example.com/cover.jpg",
		);
		expect(confirmButton().hasAttribute("data-error")).toBe(false);
	});

	it("lets an agent zoom the crop and confirm it", async () => {
		const agent = createAgent();
		const onCrop = vi.fn();
		render(<Cropper onCrop={onCrop} />);
		await loadImage();
		const entries = agent.snapshot();
		const cropper = entries.find((entry) => entry.component === "image-cropper");
		const confirm = entries.find((entry) => entry.component === "image-cropper-confirm");
		expect(confirm).toMatchObject({ label: "Save cover", actions: ["confirm"] });

		// The bridge checks each change took, so React renders as in a browser here, outside `act`.
		const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
		environment.IS_REACT_ACT_ENVIRONMENT = false;
		const result = await agent
			.act({
				steps: [
					{ ref: cropper?.ref ?? "", action: "setZoom", args: [2] },
					{ ref: confirm?.ref ?? "", action: "confirm" },
				],
			})
			.finally(() => {
				environment.IS_REACT_ACT_ENVIRONMENT = true;
			});

		expect(result).toMatchObject({ ok: true });
		expect(cropImage).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ width: 400, height: 225 }),
			expect.anything(),
		);
		expect(onCrop).toHaveBeenCalled();
	});
});
