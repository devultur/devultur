// @vitest-environment jsdom
import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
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
const modes = ["box", "frame"] as const;
function load(width = 1000) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, {
		naturalWidth: { value: width, configurable: true },
		naturalHeight: { value: 600, configurable: true },
	});
	fireEvent.load(image);
}
const cases = ["flush", "normal", "commit", "layout", "ignored"] as const;
it.each(
	modes.flatMap((mode) => cases.map((kind) => ({ kind, mode }))),
)("commits the owner's $mode crop after a $kind update", ({ mode, kind }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Follow({ ready }: { ready: boolean }) {
		useLayoutEffect(() => {
			if (ready) controller.flip();
		}, [ready]);
		return null;
	}
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		function apply() {
			controller.setCrop({ ...initial, y: 43 });
			if (kind !== "layout" && kind !== "commit") controller.flip();
		}
		return (
			<>
				<button type="button" onClick={apply}>
					Apply
				</button>
				<Follow ready={kind === "layout" && crop?.y === 35} />
				<ImageCropper
					src="a"
					mode={mode}
					crop={crop}
					controller={controller}
					onCropChange={(next) => {
						// Only a separate render (effect or commit) can expose a corrected
						// first crop to the following command.
						if (!next.flipX) return setCrop(kind === "layout" || kind === "commit" ? { ...next, y: 35 } : next);
						if (kind === "ignored") return;
						const corrected = { ...next, y: kind === "normal" || kind === "flush" ? 50 : next.y };
						if (kind === "flush") return flushSync(() => setCrop(corrected));
						setCrop(corrected);
					}}
					onCropCommit={(next) => {
						events.push(`${next.y}:${next.flipX}`);
						if (kind === "commit" && events.length === 1) controller.flip();
					}}
				>
					<ImageCropperViewport>
						<ImageCropperImage alt="Photo" />
					</ImageCropperViewport>
				</ImageCropper>
			</>
		);
	}
	render(<Owner />);
	load();
	fireEvent.click(screen.getByText("Apply"));
	const first = kind === "layout" || kind === "commit" ? 35 : 43;
	const expected = kind === "normal" || kind === "flush" ? 50 : first;
	expect(controller.getCrop()).toMatchObject({ y: expected, flipX: kind !== "ignored" });
	expect(events).toEqual(kind === "ignored" ? [`${first}:false`] : [`${first}:false`, `${expected}:true`]);
});
it.each(
	modes.flatMap((mode) => [true, false].map((controlled) => ({ mode, controlled }))),
)("accepts a new $mode decision after rejection (controlled=$controlled)", ({ mode, controlled }) => {
	const requests: string[] = [];
	function view(src: string, override = false) {
		return (
			<ImageCropper
				src={src}
				mode={mode}
				crop={override ? initial : undefined}
				onCropChange={(_, details) => {
					if (details.reason !== "image-load") return;
					requests.push(src);
					if (requests.length === 2) details.cancel();
				}}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
				</ImageCropperViewport>
				<ImageCropperConfirm onCrop={() => {}}>Save</ImageCropperConfirm>
			</ImageCropper>
		);
	}
	const mounted = render(view("a"));
	load();
	mounted.rerender(view("b"));
	load();
	expect(screen.getByText("Save")).toHaveProperty("disabled", true);
	if (controlled) mounted.rerender(view("b", true));
	else {
		mounted.rerender(view("c"));
		mounted.rerender(view("b"));
		load();
		expect(requests).toEqual(["a", "b", "b"]);
	}
	expect(screen.getByText("Save")).toHaveProperty("disabled", false);
});
