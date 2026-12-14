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
		{ source: photo, getCrop: () => crop, controller, ...options },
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
	vi.unstubAllEnvs();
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
			expect(view.state.pending).toBe(true);
			expect(view.root.hasAttribute("data-pending")).toBe(true);
			expect(view.root.getAttribute("aria-busy")).toBe("true");
			expect(view.root.getAttribute("aria-disabled")).toBe("true");
			expect(view.root.hasAttribute("disabled")).toBe(false);

			bake.finish(baked);
			await flush();
			expect(onCrop).toHaveBeenCalledWith(baked);
			expect(view.root.hasAttribute("data-pending")).toBe(false);
			expect(view.root.hasAttribute("aria-busy")).toBe(false);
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

	it("can't be pressed while it's disabled, like while the cropper's image loads", async () => {
		const disabled = mountConfirm({ disabled: true });
		try {
			expect(disabled.view.root.hasAttribute("disabled")).toBe(true);
			expect(disabled.view.root.hasAttribute("data-disabled")).toBe(true);
			await expect(disabled.controller.confirm()).resolves.toBeNull();
		} finally {
			disabled.view.unmount();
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

	it("hands a failed bake to onError, holds it as its error, and is ready to try again", async () => {
		const onError = vi.fn();
		vi.mocked(bakeCroppedImage).mockRejectedValueOnce("decode failed");
		const { view, controller } = mountConfirm({ onError });
		try {
			await expect(controller.confirm()).resolves.toBeNull();
			expect(onError).toHaveBeenCalledWith(new Error("decode failed"));
			expect(view.state).toMatchObject({ pending: false, error: new Error("decode failed") });
			expect(view.root.hasAttribute("data-error")).toBe(true);

			await expect(controller.confirm()).resolves.toBe(baked);
			expect(view.state.error).toBeUndefined();
			expect(view.root.hasAttribute("data-error")).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("without onError, throws from confirm, and a press's failure stays in its error state, said on the console", async () => {
		const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
		const failure = new Error("decode failed");
		vi.mocked(bakeCroppedImage).mockRejectedValue(failure);
		const { view, controller } = mountConfirm();
		try {
			await expect(controller.confirm()).rejects.toBe(failure);
			view.root.click();
			await flush();
			expect(view.state.error).toBe(failure);
			expect(view.root.hasAttribute("data-error")).toBe(true);
			expect(logged).toHaveBeenCalledWith(expect.stringContaining("didn't bake"), failure);
		} finally {
			view.unmount();
			logged.mockRestore();
		}
	});

	it("keeps a press's failure off the console in production, as ui-sdk does", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.mocked(bakeCroppedImage).mockRejectedValue(new Error("decode failed"));
		const { view } = mountConfirm();
		try {
			view.root.click();
			await flush();
			expect(view.state.error).toEqual(new Error("decode failed"));
			expect(logged).not.toHaveBeenCalled();
		} finally {
			view.unmount();
			logged.mockRestore();
		}
	});

	it("lets an onCrop that throws throw, rather than calling it a failed bake", async () => {
		const onError = vi.fn();
		const thrown = new Error("upload failed");
		const { view, controller } = mountConfirm({
			onError,
			onCrop: () => {
				throw thrown;
			},
		});
		try {
			await expect(controller.confirm()).rejects.toBe(thrown);
			expect(onError).not.toHaveBeenCalled();
			expect(view.state.error).toBeUndefined();
		} finally {
			view.unmount();
		}
	});

	it("sends an onCrop that throws on a press where the page hears uncaught errors, not as a failed bake", async () => {
		const reported = vi.fn();
		vi.stubGlobal("reportError", reported);
		const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
		const thrown = new Error("upload failed");
		const { view } = mountConfirm({
			onCrop: () => {
				throw thrown;
			},
		});
		try {
			view.root.click();
			await flush();
			expect(reported).toHaveBeenCalledWith(thrown);
			expect(logged).not.toHaveBeenCalled();
			expect(view.state.error).toBeUndefined();
		} finally {
			view.unmount();
			logged.mockRestore();
		}
	});

	it("doesn't hand over a bake that ends once the button left the page, like a dialog closed meanwhile", async () => {
		const onCrop = vi.fn();
		const bake = pendingBake();
		const { view, controller } = mountConfirm({ onCrop });
		const confirming = controller.confirm();
		await flush();
		view.unmount();
		bake.finish(baked);

		await expect(confirming).resolves.toBe(baked);
		expect(onCrop).not.toHaveBeenCalled();
	});

	it("leaves a bake that fails once the button left the page to confirm's caller, not onError", async () => {
		const onError = vi.fn();
		const bake = pendingBake();
		const { view, controller } = mountConfirm({ onError });
		const confirming = controller.confirm();
		await flush();
		view.unmount();
		const failure = new Error("decode failed");
		bake.fail(failure);

		await expect(confirming).rejects.toBe(failure);
		expect(onError).not.toHaveBeenCalled();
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
	it("lets an agent confirm, waiting for the bake", async () => {
		const agent = createAgent();
		const onCrop = vi.fn();
		vi.mocked(bakeCroppedImage).mockImplementation(
			() => new Promise((resolve) => setTimeout(() => resolve(baked), 300)),
		);
		const { view } = mountConfirm({ onCrop });
		try {
			const [button] = agent.snapshot().filter((entry) => entry.component === "image-cropper-confirm");
			expect(button).toMatchObject({ label: "Crop", actions: ["confirm"] });

			const result = await agent.act({ steps: [{ ref: button?.ref ?? "", action: "confirm" }] });
			expect(result).toMatchObject({ ok: true });
			expect(onCrop).toHaveBeenCalledWith(baked);
		} finally {
			view.unmount();
		}
	});

	it("doesn't offer an agent confirm while it's disabled", () => {
		const agent = createAgent();
		const { view } = mountConfirm({ disabled: true });
		try {
			const [button] = agent.snapshot().filter((entry) => entry.component === "image-cropper-confirm");
			expect(button?.actions ?? []).not.toContain("confirm");
		} finally {
			view.unmount();
		}
	});

	it("tells an agent a bake failed", async () => {
		const agent = createAgent();
		vi.mocked(bakeCroppedImage).mockImplementation(
			() => new Promise((_resolve, reject) => setTimeout(() => reject(new Error("decode failed")), 100)),
		);
		const { view } = mountConfirm({ onError: () => {} });
		try {
			const [button] = agent.snapshot().filter((entry) => entry.component === "image-cropper-confirm");
			const result = await agent.act({ steps: [{ ref: button?.ref ?? "", action: "confirm" }] });
			expect(JSON.stringify(result)).toContain("decode failed");
			expect(result).toMatchObject({ ok: false });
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
