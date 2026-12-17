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
			expect(logged).toHaveBeenCalledWith(expect.stringContaining("confirm failed"), failure);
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

	it("keeps a press's failure off the console where there's no process and no bundler said what it is", async () => {
		const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.mocked(bakeCroppedImage).mockRejectedValue(new Error("decode failed"));
		const { view } = mountConfirm();
		try {
			// Reading `process.env.NODE_ENV` throws, as it does with no `process` at all. The global stays an object:
			// Vitest's own RPC writes `process.nextTick` in the meantime.
			vi.stubGlobal("process", { nextTick: process.nextTick.bind(process) });
			view.root.click();
			await flush();
			vi.unstubAllGlobals();
			expect(view.state.error).toEqual(new Error("decode failed"));
			expect(logged).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllGlobals();
			view.unmount();
			logged.mockRestore();
		}
	});

	it("stays busy while the Promise onCrop returns runs, like an upload, as a ui-sdk Button's action", async () => {
		let finishUpload: () => void = () => {};
		const onCrop = vi.fn(() => new Promise<void>((resolve) => (finishUpload = resolve)));
		const { view, controller } = mountConfirm({ onCrop });
		try {
			const confirming = controller.confirm();
			await flush();
			expect(onCrop).toHaveBeenCalledWith(baked);
			expect(view.state.pending).toBe(true);
			expect(view.root.getAttribute("aria-busy")).toBe("true");
			await expect(controller.confirm()).resolves.toBeNull();

			finishUpload();
			await expect(confirming).resolves.toBe(baked);
			expect(view.state.pending).toBe(false);
			expect(bakeCroppedImage).toHaveBeenCalledTimes(1);
		} finally {
			view.unmount();
		}
	});

	it.each([
		[
			"throws",
			(error: Error) => () => {
				throw error;
			},
		],
		["rejects", (error: Error) => () => Promise.reject(error)],
	] as const)("fails the confirm when onCrop %s, as a failed bake does", async (_how, failingWith) => {
		const onError = vi.fn();
		const thrown = new Error("upload failed");
		const { view, controller } = mountConfirm({ onError, onCrop: failingWith(thrown) });
		try {
			await expect(controller.confirm()).resolves.toBeNull();
			expect(onError).toHaveBeenCalledWith(thrown);
			expect(view.state).toMatchObject({ pending: false, error: thrown });
			expect(view.root.hasAttribute("data-error")).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("starts each press without the last one's error, as a ui-sdk Button does, even one turned down", async () => {
		let shownCrop = crop;
		vi.mocked(bakeCroppedImage).mockRejectedValueOnce(new Error("decode failed"));
		const onReject = vi.fn();
		const { view } = mountConfirm({ minWidth: 400, onReject, onError: () => {}, getCrop: () => shownCrop });
		try {
			view.root.click();
			await flush();
			expect(view.root.hasAttribute("data-error")).toBe(true);

			shownCrop = { ...crop, width: 300 };
			view.root.click();
			await flush();
			expect(onReject).toHaveBeenCalledWith("too_small");
			expect(view.state.error?.message).toContain("300 pixels wide, narrower than minWidth (400)");
			expect(view.root.hasAttribute("data-error")).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("sends an onError that throws on a press where the page hears uncaught errors, not as a failed confirm", async () => {
		const reported = vi.fn();
		vi.stubGlobal("reportError", reported);
		const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
		const thrown = new Error("toast failed");
		vi.mocked(bakeCroppedImage).mockRejectedValue(new Error("decode failed"));
		const { view } = mountConfirm({
			onError: () => {
				throw thrown;
			},
		});
		try {
			view.root.click();
			await flush();
			expect(reported).toHaveBeenCalledWith(thrown);
			expect(logged).not.toHaveBeenCalled();
		} finally {
			view.unmount();
			logged.mockRestore();
		}
	});

	it.each([
		"ends",
		"fails",
	] as const)("drops a bake that %s once the button left the page, like a dialog closed meanwhile", async (outcome) => {
		const onCrop = vi.fn();
		const onError = vi.fn();
		const bake = pendingBake();
		const { view, controller } = mountConfirm({ onCrop, onError });
		const confirming = controller.confirm();
		await flush();
		view.unmount();
		await expect(confirming).resolves.toBeNull();

		if (outcome === "ends") bake.finish(baked);
		else bake.fail(new Error("decode failed"));
		await flush();
		expect([onCrop.mock.calls.length, onError.mock.calls.length]).toEqual([0, 0]);
	});

	it.each([
		"ends",
		"fails",
	] as const)("hears how an upload onCrop started %s, even once the button left the page", async (outcome) => {
		let endUpload: () => void = () => {};
		const failure = new Error("upload failed");
		const onCrop = vi.fn(
			() => new Promise<void>((resolve, reject) => (endUpload = outcome === "ends" ? resolve : () => reject(failure))),
		);
		const onError = vi.fn();
		const { view, controller } = mountConfirm({ onCrop, onError });
		const confirming = controller.confirm();
		await flush();
		expect(onCrop).toHaveBeenCalledWith(baked);
		view.unmount();
		endUpload();

		await expect(confirming).resolves.toBe(outcome === "ends" ? baked : null);
		expect(onError.mock.calls).toEqual(outcome === "ends" ? [] : [[failure]]);
	});

	it("sends an upload that fails once the button left the page where uncaught errors go, with no onError", async () => {
		const reported = vi.fn();
		vi.stubGlobal("reportError", reported);
		let failUpload: (error: Error) => void = () => {};
		const onCrop = vi.fn(() => new Promise<void>((_resolve, reject) => (failUpload = reject)));
		const { view } = mountConfirm({ onCrop });
		view.root.click();
		await flush();
		expect(onCrop).toHaveBeenCalled();
		view.unmount();
		const failure = new Error("upload failed");
		failUpload(failure);
		await flush();
		expect(reported).toHaveBeenCalledWith(failure);
	});

	it("settles a failure that can't even be a string, keeping it as its cause", async () => {
		const onError = vi.fn();
		const shapeless = Object.create(null);
		const { view, controller } = mountConfirm({ onError, onCrop: () => Promise.reject(shapeless) });
		try {
			await expect(controller.confirm()).resolves.toBeNull();
			expect(onError.mock.calls[0]?.[0]).toMatchObject({ cause: shapeless });
			expect(view.state.pending).toBe(false);
		} finally {
			view.unmount();
		}
	});

	it("drops a bake once its button is off the page, even before its instance is destroyed", async () => {
		const onCrop = vi.fn();
		const bake = pendingBake();
		const { view, controller } = mountConfirm({ onCrop });
		try {
			const confirming = controller.confirm();
			await flush();
			view.root.remove();
			bake.finish(baked);

			await expect(confirming).resolves.toBeNull();
			expect(onCrop).not.toHaveBeenCalled();
			expect(view.state).toMatchObject({ pending: false, errorShown: false });
			expect(view.state.error?.message).toContain("left the page");
		} finally {
			view.unmount();
		}
	});

	it("keeps what a failure that isn't an Error was, as its cause", async () => {
		const onError = vi.fn();
		const refusal = { status: 413 };
		vi.mocked(bakeCroppedImage).mockRejectedValueOnce(refusal);
		const { view, controller } = mountConfirm({ onError });
		try {
			await expect(controller.confirm()).resolves.toBeNull();
			expect(onError.mock.calls[0]?.[0]).toMatchObject({ cause: refusal });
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
	it("lets an agent confirm, waiting for the bake and the upload onCrop starts", async () => {
		const agent = createAgent();
		let isUploaded = false;
		const onCrop = vi.fn(
			() =>
				new Promise<void>((resolve) =>
					setTimeout(() => {
						isUploaded = true;
						resolve();
					}, 200),
				),
		);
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
			expect(isUploaded).toBe(true);
		} finally {
			view.unmount();
		}
	});

	it("tells an agent at once that the button left the page before handing the crop over", async () => {
		const agent = createAgent();
		const bake = pendingBake();
		const { view } = mountConfirm();
		const [button] = agent.snapshot().filter((entry) => entry.component === "image-cropper-confirm");
		const startedAt = Date.now();
		const acting = agent.act({ steps: [{ ref: button?.ref ?? "", action: "confirm" }] });
		await new Promise((resolve) => setTimeout(resolve, 100));
		view.unmount();

		const result = await acting;
		expect(Date.now() - startedAt).toBeLessThan(2000);
		expect(result).toMatchObject({ ok: false });
		expect(JSON.stringify(result)).toContain("left the page");
		bake.finish(baked);
	});

	it.each([
		"ends",
		"fails",
	] as const)("lets an agent hear how an upload %s once the button left the page mid-upload, as for a ui-sdk Button", async (outcome) => {
		const agent = createAgent();
		const onCrop = vi.fn(
			() =>
				new Promise<void>((resolve, reject) =>
					setTimeout(() => (outcome === "ends" ? resolve() : reject(new Error("upload failed"))), 300),
				),
		);
		const { view } = mountConfirm({ onCrop, onError: () => {} });
		const [button] = agent.snapshot().filter((entry) => entry.component === "image-cropper-confirm");
		const acting = agent.act({ steps: [{ ref: button?.ref ?? "", action: "confirm" }] });
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(onCrop).toHaveBeenCalled();
		view.unmount();

		const result = await acting;
		expect(result).toMatchObject({ ok: outcome === "ends" });
		if (outcome === "fails") expect(JSON.stringify(result)).toContain("upload failed");
	});

	it("tells an agent a crop too narrow to bake was turned down", async () => {
		const agent = createAgent();
		const onReject = vi.fn();
		const { view } = mountConfirm({ minWidth: 1280, onReject });
		try {
			const [button] = agent.snapshot().filter((entry) => entry.component === "image-cropper-confirm");
			const result = await agent.act({ steps: [{ ref: button?.ref ?? "", action: "confirm" }] });
			expect(result).toMatchObject({ ok: false });
			expect(JSON.stringify(result)).toContain("narrower than minWidth (1280)");
			expect(onReject).toHaveBeenCalledWith("too_small");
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
	it("tells renderers onCrop's return matters, as ui-sdk's Button tells them of its action", () => {
		// Vue then passes it as a prop, not an emit, and a custom element as a property, so its Promise keeps it pending.
		expect(imageCropperConfirm.options).toMatchObject({ onCrop: "action", getCrop: "value" });
	});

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
