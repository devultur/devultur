// @vitest-environment jsdom
import { type ComponentPropsWithRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["crop"], "photo.png")) }));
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
async function move(clientY: number) {
	fireEvent.pointerMove(document, { ...pointer, clientY });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

function DelayedRoot({ enabled, ...props }: ComponentPropsWithRef<"div"> & { enabled: boolean }) {
	return enabled ? <div {...props} /> : null;
}

it.each(
	["normal", "delayed"].flatMap((root) => [39, 41, 44, 55].map((y) => ({ root, y }))),
)("honors the parent decision at y=$y while closing the $root editor", async ({ root, y }) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const events: string[] = [];
	function Editor() {
		const [visible, setVisible] = useState(true);
		const [enabled, setEnabled] = useState(false);
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<>
				<button type="button" onClick={() => setEnabled(true)}>
					Mount now
				</button>
				<output data-testid="selection">{crop?.y}</output>
				{visible && (
					<ImageCropper
						src="/photo.png"
						crop={crop}
						render={root === "delayed" ? <DelayedRoot enabled={enabled} /> : undefined}
						onCropChange={(next) => setCrop(next.y === 39 ? { ...next, y, height: 540 - y } : next)}
						onPointerUp={() => setVisible(false)}
						onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
					/>
				)}
			</>
		);
	}
	render(<Editor />);
	if (root === "delayed") fireEvent.click(screen.getByText("Mount now"));
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	events.length = 0;
	const edge = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(edge, pointer);
	await move(82);
	fireEvent.keyDown(edge, { key: "ArrowUp" });
	if (y === 55) await move(95);
	act(() => {
		if (y !== 55) fireEvent.pointerMove(document, { ...pointer, clientY: 79 });
		fireEvent.pointerUp(edge, { ...pointer, clientY: y === 55 ? 95 : 79, buttons: 0 });
	});
	await act(settle);
	expect(screen.queryByRole("img")).toBeNull();
	expect(screen.getByTestId("selection").textContent).toBe(String(y));
	expect(events).toEqual(y === 41 ? ["step-key:41"] : ["step-key:41", `drag:${y}`]);
});

it.each(
	["click", "Escape", "blur", "cancel"].flatMap((end) => [39, 41, 44].map((y) => ({ end, y }))),
)("begins the next gesture at the rendered y=$y on $end", async ({ end, y }) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const events: string[] = [];
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={(next) => setCrop(next.y === 30 ? { ...next, y, height: 540 - y } : next)}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
				onCrop={vi.fn()}
			/>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	events.length = 0;
	const edge = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(edge, pointer);
	await move(82);
	fireEvent.keyDown(edge, { key: "ArrowUp" });
	await move(95);
	expect(controller.getCrop()?.y).toBe(55);
	const last = { ...pointer, clientY: y === 39 ? 79 : 70 };
	act(() => {
		fireEvent.pointerMove(document, last);
		fireEvent.pointerUp(edge, { ...last, buttons: 0 });
		fireEvent.pointerDown(edge, pointer);
	});
	await act(settle);
	expect(controller.getCrop()?.y).toBe(y);
	if (end !== "click") await move(80);
	if (end === "Escape") fireEvent.keyDown(document, { key: "Escape" });
	else if (end === "blur") fireEvent.blur(window);
	else fireEvent.pointerCancel(document, pointer);
	await act(settle);
	expect(events).toEqual(y === 41 ? ["step-key:41"] : ["step-key:41", `drag:${y}`]);
	expect(controller.getCrop()?.y).toBe(y);
	const save = screen.getByRole("button", { name: "Crop image" });
	fireEvent.pointerDown(save, pointer);
	fireEvent.pointerUp(save, { ...pointer, buttons: 0 });
	fireEvent.click(save);
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith(
		"/photo.png",
		expect.objectContaining({ y, height: 540 - y }),
		expect.anything(),
	);
});
