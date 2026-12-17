// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
	createImageCropperController,
	ImageCropper,
	ImageCropperConfirm,
	ImageCropperImage,
	type ImageCropperProps,
	ImageCropperViewport,
} from "./image-cropper";

afterEach(cleanup);
const initial = { x: 100, y: 60, width: 800, height: 480 };
const moved = { ...initial, y: 43 };
const modes = ["box", "frame"] as const;

function editor(
	mode: (typeof modes)[number],
	settings: { cancelFlip?: boolean; redirect?: boolean; ignore?: boolean } = {},
) {
	const controller = createImageCropperController();
	const commits = vi.fn();
	const reads: (number | undefined)[] = [];
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				src="photo.png"
				mode={mode}
				controller={controller}
				crop={crop}
				onCropChange={(next, details) => {
					reads.push(controller.getCrop()?.y);
					if (settings.redirect && next.flipX) {
						details.cancel();
						controller.flip("vertical");
						return;
					}
					if (settings.cancelFlip && next.flipX) return details.cancel();
					if (!settings.ignore) setCrop(next);
				}}
				onCropCommit={commits}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	let runCommands = () => {};
	render(
		<>
			<Editor />
			<button type="button" onClick={() => runCommands()}>
				Apply
			</button>
		</>,
	);
	const image = screen.getByRole("img");
	Object.defineProperties(image, {
		naturalWidth: { value: 1000 },
		naturalHeight: { value: 600 },
	});
	fireEvent.load(image);
	function click(run: () => void) {
		runCommands = run;
		fireEvent.click(screen.getByText("Apply"));
	}
	return { controller, commits, reads, click };
}

it.each(modes)("composes writes while reads stay controlled in %s", (mode) => {
	const { controller, commits, reads, click } = editor(mode);
	click(() => {
		expect(controller.setCrop(moved)).toBe(true);
		expect(controller.getCrop()?.y).toBe(60);
		expect(controller.flip()).toBe(true);
	});
	expect(reads).toEqual([60, 60]);
	expect(commits.mock.calls.map(([crop]) => crop)).toMatchObject([
		{ y: 43, flipX: false },
		{ y: 43, flipX: true },
	]);
	expect(controller.getCrop()).toMatchObject({ y: 43, flipX: true });
});

it.each(modes)("keeps the last accepted step across cancellation and a no-op in %s", (mode) => {
	const { controller, commits, click } = editor(mode, { cancelFlip: true });
	click(() => {
		expect(controller.setCrop(moved)).toBe(true);
		expect(controller.flip()).toBe(false);
		expect(controller.setCrop(moved)).toBe(false);
		expect(controller.flip("vertical")).toBe(true);
	});
	expect(commits).toHaveBeenCalledTimes(2);
	expect(controller.getCrop()).toMatchObject({ y: 77, flipX: false, flipY: true });
});

it.each(modes)("uses the controlled value again on a later turn in %s", async (mode) => {
	const { controller, reads, click } = editor(mode, { ignore: true });
	click(() => {
		controller.setCrop(moved);
	});
	await Promise.resolve();
	click(() => {
		expect(controller.setCrop(initial)).toBe(false);
	});
	expect(reads).toEqual([60]);
	expect(controller.getCrop()).toMatchObject(initial);
});

it.each(modes)("a nested replacement keeps the previous %s step", (mode) => {
	const { controller, click, commits } = editor(mode, { redirect: true });
	click(() => {
		expect(controller.setCrop(moved)).toBe(true);
		expect(controller.flip()).toBe(false);
	});
	expect(controller.getCrop()).toMatchObject({ y: 77, flipY: true, flipX: false });
	expect(commits.mock.calls.map(([crop]) => crop.y)).toEqual([43, 77]);
});

it.each(
	modes.flatMap((mode) => [1000, 875].map((width) => ({ mode, width }))),
)("requires an accepted $mode crop after replacing a file at width $width", ({ mode, width }) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	const declined = vi.fn();
	const renderPhoto = (src: string) => (
		<ImageCropper
			mode={mode}
			src={src}
			controller={controller}
			onCropCommit={commits}
			onCropChange={(_, details) => {
				if (src === "b" && details.reason === "image-load") {
					declined();
					details.cancel();
				}
			}}
		>
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
			</ImageCropperViewport>
			<ImageCropperConfirm onCrop={vi.fn()}>Export</ImageCropperConfirm>
		</ImageCropper>
	);
	const load = (width: number) => {
		const image = screen.getByRole("img");
		Object.defineProperties(image, {
			naturalWidth: { value: width, configurable: true },
			naturalHeight: { value: 600, configurable: true },
		});
		fireEvent.load(image);
	};
	const view = render(renderPhoto("a"));
	load(1000);
	commits.mockClear();
	view.rerender(renderPhoto("b"));
	load(width);
	expect(declined).toHaveBeenCalledTimes(1);
	expect(commits).not.toHaveBeenCalled();
	expect(screen.getByText("Export")).toHaveProperty("disabled", true);
});

it.each(modes)("retains the default crop until a picked file loads in %s", (mode) => {
	const controller = createImageCropperController();
	const source = new File(["example"], "test.png", { type: "image/png" });
	const urls = URL;
	vi.stubGlobal(
		"URL",
		class extends urls {
			static override createObjectURL() {
				return "blob:photo";
			}
			static override revokeObjectURL() {}
		},
	);
	try {
		const view = render(
			<ImageCropper src={source} controller={controller} mode={mode} defaultCrop={moved}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
				</ImageCropperViewport>
			</ImageCropper>,
		);
		const image = screen.getByRole("img");
		Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
		fireEvent.load(image);
		expect(controller.getCrop()).toMatchObject(moved);
		view.unmount();
	} finally {
		vi.unstubAllGlobals();
	}
});
