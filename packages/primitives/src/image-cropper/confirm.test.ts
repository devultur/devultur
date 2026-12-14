// @vitest-environment jsdom
// The confirm button: when it can be pressed, the one bake it runs at a time, a crop too narrow to bake, a bake that
// fails, and what an agent sees. The bake itself is the browser's, checked in a browser.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAgent } from "@ui-sdk/core/agent";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { checkServer, mount } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bakeCroppedImage } from "./bake";
import { createImageCropperConfirmController, type ImageCropperConfirmOptions, imageCropperConfirm } from "./confirm";

vi.mock("./bake", async (original) => ({ ...(await original<object>()), bakeCroppedImage: vi.fn() }));

const photo = new File(["jpeg"], "photo.jpg", { type: "image/jpeg" });
const baked = new File(["webp"], "photo.webp", { type: "image/webp" });
const crop = { x: 0, y: 0, width: 800, height: 450, rotation: 0 as const, flipX: false, flipY: false };

// A bake that ends when the test says.
function pendingBake() {
	let finish: (file: File) => void = () => {};
	let fail: (error: unknown) => void = () => {};
	vi.mocked(bakeCroppedImage).mockImplementation(
		() =>
			new Promise<File>((resolve, reject) => {
				finish = resolve;
				fail = reject;
			}),
	);
	return { finish: (file: File) => finish(file), fail: (error: unknown) => fail(error) };
}

function mountConfirm(options: ImageCropperConfirmOptions = {}) {
	const controller = createImageCropperConfirmController();
	const view = mount(
		imageCropperConfirm,
		{ source: photo, getCrop: () => crop, ready: true, controller, ...options },
		"<root as='button'>Crop</root>",
	);
	return { view, controller };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
	vi.mocked(bakeCroppedImage).mockResolvedValue(baked);
});

afterEach(() => {
	vi.mocked(bakeCroppedImage).mockReset();
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

describe("image cropper confirm", () => {
	it("bakes the crop once pressed, says it's busy meanwhile, and hands the file to onCrop", async () => {
		const onCrop = vi.fn();
		const bake = pendingBake();
		const { view } = mountConfirm({ onCrop, outputFormat: "jpeg", maxWidth: 1024, quality: 0.7, shape: "circle" });
		try {
			view.root.click();
			await flush();
			expect(bakeCroppedImage).toHaveBeenCalledWith(photo, crop, {
				outputFormat: "jpeg",
				maxWidth: 1024,
				quality: 0.7,
				shape: "circle",
			});
			expect(view.root.hasAttribute("data-baking")).toBe(true);
			expect(view.root.getAttribute("aria-disabled")).toBe("true");
			expect(view.root.hasAttribute("disabled")).toBe(false);

			bake.finish(baked);
			await flush();
			expect(onCrop).toHaveBeenCalledWith(baked);
			expect(view.root.hasAttribute("data-baking")).toBe(false);
			expect(view.root.hasAttribute("aria-disabled")).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("bakes one at a time: a press while it bakes does nothing", async () => {
		const bake = pendingBake();
		const { view, controller } = mountConfirm();
		try {
			view.root.click();
			await flush();
			await expect(controller.confirm()).resolves.toBeNull();
			view.root.click();
			expect(bakeCroppedImage).toHaveBeenCalledTimes(1);

			bake.finish(baked);
			await flush();
			vi.mocked(bakeCroppedImage).mockResolvedValue(baked);
			await expect(controller.confirm()).resolves.toBe(baked);
			expect(bakeCroppedImage).toHaveBeenCalledTimes(2);
		} finally {
			view.unmount();
		}
	});

	it("can't be pressed until the cropper has a crop, nor while it's disabled", async () => {
		for (const options of [{ ready: false }, { disabled: true }]) {
			const { view, controller } = mountConfirm(options);
			try {
				expect(view.root.hasAttribute("disabled")).toBe(true);
				await expect(controller.confirm()).resolves.toBeNull();
			} finally {
				view.unmount();
			}
		}
		expect(bakeCroppedImage).not.toHaveBeenCalled();

		const { view, controller } = mountConfirm();
		try {
			expect(view.root.hasAttribute("disabled")).toBe(false);
			await expect(controller.confirm()).resolves.toBe(baked);
		} finally {
			view.unmount();
		}
	});

	it("turns down a crop narrower than minWidth instead of scaling it up", async () => {
		const onReject = vi.fn();
		const onCrop = vi.fn();
		const narrow = mountConfirm({ minWidth: 801, onReject, onCrop });
		try {
			await expect(narrow.controller.confirm()).resolves.toBeNull();
			expect(onReject).toHaveBeenCalledWith("too_small");
			expect([bakeCroppedImage, onCrop].map((fn) => vi.mocked(fn).mock.calls.length)).toEqual([0, 0]);
		} finally {
			narrow.view.unmount();
		}

		const wide = mountConfirm({ minWidth: 800, onReject });
		try {
			await expect(wide.controller.confirm()).resolves.toBe(baked);
			expect(onReject).toHaveBeenCalledTimes(1);
		} finally {
			wide.view.unmount();
		}
	});

	it("hands a failed bake to onError, and is ready to try again", async () => {
		const onError = vi.fn();
		vi.mocked(bakeCroppedImage).mockRejectedValueOnce("decode failed");
		const { view, controller } = mountConfirm({ onError });
		try {
			await expect(controller.confirm()).resolves.toBeNull();
			expect(onError).toHaveBeenCalledWith(new Error("decode failed"));
			expect(view.state.isBaking).toBe(false);
			await expect(controller.confirm()).resolves.toBe(baked);
		} finally {
			view.unmount();
		}
	});

	it("without onError, throws from confirm, and reports a press's failure as the page's uncaught errors", async () => {
		const reportError = vi.fn();
		vi.stubGlobal("reportError", reportError);
		const failure = new Error("decode failed");
		vi.mocked(bakeCroppedImage).mockRejectedValue(failure);
		const { view, controller } = mountConfirm();
		try {
			await expect(controller.confirm()).rejects.toBe(failure);
			view.root.click();
			await flush();
			expect(reportError).toHaveBeenCalledWith(failure);
		} finally {
			view.unmount();
		}
	});

	it("does nothing without an image or a crop", async () => {
		for (const options of [{ source: null }, { getCrop: () => null }]) {
			const { view, controller } = mountConfirm(options);
			try {
				await expect(controller.confirm()).resolves.toBeNull();
			} finally {
				view.unmount();
			}
		}
		expect(bakeCroppedImage).not.toHaveBeenCalled();
	});
});

describe("image cropper confirm with an agent", () => {
	it("shows an agent whether there's a crop to confirm, and confirms when asked", async () => {
		const agent = createAgent();
		const onCrop = vi.fn();
		const { view } = mountConfirm({ onCrop });
		try {
			const [button] = agent.snapshot().filter((entry) => entry.component === "image-cropper-confirm");
			expect(button).toMatchObject({ label: "Crop", actions: ["confirm"], isReady: true, isBaking: false });

			const result = await agent.act({ steps: [{ ref: button?.ref ?? "", action: "confirm" }] });
			expect(result).toMatchObject({ ok: true });
			expect(onCrop).toHaveBeenCalledWith(baked);
		} finally {
			view.unmount();
		}
	});
});

describe("image cropper rendering", () => {
	it("renders on the server without reading browser globals", () => {
		const html = checkServer(imageCropperConfirm, {}, "<root as='button'>Crop</root>");
		expect(html).toContain('data-slot="image-cropper-confirm"');
	});

	it("is styled only through ui-sdk's cropper parts and the confirm button", () => {
		const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
		const styled = new Set([...css.matchAll(/data-slot="(image-cropper[a-z-]*)"/g)].map(([, slot]) => slot));
		const parts = [
			...Object.keys(imageCropper.slots).map((slot) => (slot === "root" ? "image-cropper" : `image-cropper-${slot}`)),
			"image-cropper-confirm",
		];

		expect(styled.size).toBeGreaterThan(4);
		for (const slot of styled) expect(parts, `styles.css styles ${slot}`).toContain(slot);
	});
});
