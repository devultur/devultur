// @vitest-environment jsdom
import { type ComponentPropsWithRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";
import { ImageCropperHandle, ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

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
	["normal", "delayed", "render", "ancestor", "late", "frame"].flatMap((root) =>
		[39, 41, 44, 55].map((y) => ({ root, y })),
	),
)("honors the parent decision at y=$y while closing the $root editor", async ({ root, y }) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const events: string[] = [];
	function Editor() {
		const [visible, setVisible] = useState(true);
		const [enabled, setEnabled] = useState(false);
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		const close = () => setVisible(false);
		const [late, setLate] = useState(false);
		const rendered = root === "render" ? <div onPointerUp={close} /> : undefined;
		return (
			<div onPointerUp={root === "ancestor" ? close : undefined}>
				<button type="button" onClick={() => setEnabled(true)}>
					Mount now
				</button>
				<output data-testid="selection">{crop?.y}</output>
				{visible && (
					<ImageCropper
						src="/photo.png"
						crop={crop}
						render={root === "delayed" ? <DelayedRoot enabled={enabled} /> : rendered}
						onCropChange={(next) => setCrop(next.y === 39 ? { ...next, y, height: 540 - y } : next)}
						onPointerUp={late || ["normal", "frame", "delayed"].includes(root) ? close : undefined}
						onCropCommit={(next, details) => {
							if (root === "late" && details.reason === "step-key") setLate(true);
							events.push(`${details.reason}:${next.y}`);
						}}
					/>
				)}
			</div>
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
	await act(async () => {
		if (y !== 55) fireEvent.pointerMove(document, { ...pointer, clientY: 79 });
		if (root === "frame") await new Promise(requestAnimationFrame);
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

it.each(
	["root", "handle"].flatMap((owner) => [true, false].map((moved) => ({ owner, moved }))),
)("excludes the second $owner edit from the first release (moved=$moved)", async ({ owner, moved }) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const events: string[] = [];
	const controller = createImageCropperController();
	let presses = 0;
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		function handlePress() {
			if (++presses === 2) setCrop({ ...crop!, y: 44, height: 496 });
		}
		return (
			<ImageCropper
				src="/photo.png"
				crop={crop}
				controller={controller}
				onCropChange={setCrop}
				onPointerDownCapture={owner === "root" ? handlePress : undefined}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<ImageCropperHandle position="n" onPointerDown={owner === "handle" ? handlePress : undefined} />
				</ImageCropperViewport>
			</ImageCropper>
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
	if (moved) await move(95);
	act(() => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: moved ? 95 : 82, buttons: 0 });
		fireEvent.pointerDown(edge, pointer);
		fireEvent.pointerCancel(document, pointer);
	});
	await act(settle);
	expect(controller.getCrop()?.y).toBe(44);
	expect(events).toEqual(moved ? ["step-key:41", "drag:55"] : ["step-key:41"]);
});
