// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initial } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";
import { ImageCropperConfirm, ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

const modes = ["box", "frame"] as const;
beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
async function ready(img: Element, width = 1000) {
	Object.defineProperties(img, {
		naturalWidth: { value: width, configurable: true },
		naturalHeight: { value: 600, configurable: true },
	});
	fireEvent.load(img);
	await act(settle);
}
it.each(
	modes.flatMap((mode) => [1000, 1200].map((width) => ({ mode, width }))),
)("keeps declined $mode $width after remount", async ({ mode, width }) => {
	const events = vi.fn();
	function view(src: string, key: number, ratio?: number) {
		return (
			<ImageCropper
				src={src}
				mode={mode}
				aspectRatio={ratio}
				onCropChange={(_, details) => {
					if (src === "b" && details.reason === "image-load") details.cancel();
				}}
				onCropCommit={events}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Source" key={key} />
				</ImageCropperViewport>
				<ImageCropperConfirm>Save</ImageCropperConfirm>
			</ImageCropper>
		);
	}
	const mounted = render(view("a", 1));
	await ready(screen.getByRole("img"));
	events.mockClear();
	mounted.rerender(view("b", 1));
	await ready(screen.getByRole("img"), width);
	mounted.rerender(view("b", 2));
	await ready(screen.getByRole("img"), width);
	mounted.rerender(view("b", 2, 1));
	await act(settle);
	expect(screen.getByText("Save")).toHaveProperty("disabled", true);
	expect(events).not.toHaveBeenCalled();
	mounted.rerender(view("c", 2, 1));
	await ready(screen.getByRole("img"), width);
	expect(screen.getByText("Save")).toHaveProperty("disabled", false);
});
it.each(
	modes.flatMap((mode) =>
		(
			[
				"click",
				"paste",
				"cut",
				"dragStart",
				"focusFirst",
				"nestedInput",
				"pointerMove",
				"wheel",
				"scroll",
				"keyUp",
			] as const
		).flatMap((input) => [true, false].map((shadow) => ({ mode, input, shadow }))),
	),
)("sequences $input $mode in shadow=$shadow", async ({ mode, input, shadow }) => {
	const host = document.body.appendChild(document.createElement("div"));
	const container = shadow ? host.attachShadow({ mode: "open" }).appendChild(document.createElement("div")) : host;
	const controller = createImageCropperController();
	const events: string[] = [];
	function run() {
		if (input === "focusFirst") container.querySelector("button")!.focus();
		if (input === "nestedInput") fireEvent.input(container.querySelector("button")!);

		controller.setCrop({ ...initial, y: 43 });
		controller.flip();
	}
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<>
				<button
					type="button"
					onClick={run}
					onPaste={run}
					onCut={run}
					onDragStart={run}
					onKeyUp={run}
					onScroll={run}
					onWheel={run}
					onPointerMove={run}
				>
					Apply
				</button>
				<ImageCropper
					mode={mode}
					controller={controller}
					src="/a"
					crop={crop}
					onCropChange={setCrop}
					onCropCommit={(next) => events.push(`${next.y}:${next.flipX}`)}
				/>
			</>
		);
	}
	const view = render(<Owner />, { container });
	try {
		await ready(container.querySelector("img")!);
		fireEvent[input === "focusFirst" || input === "nestedInput" ? "click" : input](container.querySelector("button")!);
		await act(settle);
		expect(events).toEqual(["43:false", "43:true"]);
		expect(controller.getCrop()).toMatchObject({ y: 43, flipX: true });
	} finally {
		view.unmount();
		host.remove();
	}
});
it.each(
	modes.flatMap((mode) =>
		[false, true].flatMap((cancel) => ["gap", "failed", "other"].map((gap) => ({ mode, cancel, gap }))),
	),
)("offers $mode crop on return after $gap cancel=$cancel", async ({ mode, gap, cancel }) => {
	const events: string[] = [];
	let declined = true;
	function view(src: string | null, ratio?: number) {
		return (
			<ImageCropper
				src={src}
				mode={mode}
				aspectRatio={ratio}
				onCropChange={(_next, details) => {
					if (src !== "b" || details.reason !== "image-load") return;
					events.push("ask");
					if (declined) details.cancel();
				}}
				onCropCommit={(_, details) => events.push(details.reason)}
			/>
		);
	}
	const mounted = render(view("a"));
	await ready(screen.getByRole("img"));
	mounted.rerender(view("b"));
	await ready(screen.getByRole("img"));
	expect(events.at(-1)).toBe("ask");
	events.length = 0;
	mounted.rerender(view(gap === "gap" ? null : "c"));
	if (gap === "failed") fireEvent.error(screen.getByRole("img"));
	declined = cancel;
	mounted.rerender(view("b"));
	await ready(screen.getByRole("img"));
	expect(events).toEqual(cancel ? ["ask"] : ["ask", "image-load"]);
	mounted.rerender(view("b", 1));
	await act(settle);
	if (cancel) expect(events).toEqual(["ask"]);
	expect(screen.getByRole("button", { name: "Crop image" })).toHaveProperty("disabled", cancel);
});
