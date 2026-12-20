// @vitest-environment jsdom

import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";
import {
	ImageCropperFlip,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperRotate,
	ImageCropperSelection,
	ImageCropperViewport,
	ImageCropperZoom,
} from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const down = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, clientX: 500, clientY: 100 };
const actions = [
	"ArrowUp",
	"blocked",
	"cancel",
	"+",
	"r",
	"setCrop",
	"same",
	"rejected",
	"stop",
	"capture",
	"immediate",
	"rotate",
	"flip",
	"zoom",
	"wheel",
] as const;
it.each(
	(["box", "frame"] as const).flatMap((mode) =>
		[true, false].flatMap((controlled) =>
			actions
				.filter((action) => action !== "wheel" || mode === "frame")
				.flatMap((action) =>
					(["blocked", "cancel", "same", "rejected"].includes(action)
						? ["continue", "release", "return"]
						: ["continue"]
					).map((end) => ({ mode, controlled, action, end })),
				),
		),
	),
)("finishes $mode after $action $end (controlled=$controlled)", async ({ mode, controlled, action, end }) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<ImageCropper
				mode={mode}
				src="/photo.png"
				controller={controller}
				crop={controlled ? crop : undefined}
				defaultCrop={controlled ? undefined : crop}
				onCropChange={(next, details) => {
					if (action === "rejected" && details.reason === "imperative") return details.cancel();
					if (action === "cancel" && details.reason === "step-key") return details.cancel();
					if (controlled) setCrop(next);
				}}
				onCropCommit={commits}
				onPointerUpCapture={
					action === "capture"
						? (e) => e.stopPropagation()
						: action === "immediate"
							? (e) => e.nativeEvent.stopImmediatePropagation()
							: undefined
				}
				onPointerUp={action === "stop" ? (event) => event.stopPropagation() : undefined}
			>
				{["flip", "rotate", "zoom", "wheel"].includes(action) ? (
					<>
						<ImageCropperViewport>
							<ImageCropperImage alt="photo" />
							<ImageCropperSelection>{mode === "box" && <ImageCropperHandle position="n" />}</ImageCropperSelection>
						</ImageCropperViewport>
						<ImageCropperRotate>Rotate</ImageCropperRotate>
						<ImageCropperFlip>Flip</ImageCropperFlip>
						<ImageCropperZoom aria-label="Zoom" />
					</>
				) : undefined}
			</ImageCropper>
		);
	}
	render(<Owner />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const target =
		mode === "box"
			? screen.getByRole("slider", { name: "Top edge" })
			: document.querySelector('[data-slot="image-cropper-viewport"]')!;
	async function move(clientY: number) {
		fireEvent.pointerMove(target, { ...down, clientY });
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
		await act(settle);
	}
	fireEvent.pointerDown(target, down);
	await move(action === "blocked" ? (mode === "box" ? 40 : 180) : 82);
	const keyTarget = mode === "box" ? target : document.querySelector('[data-slot="image-cropper-selection"]')!;
	const first = controller.getCrop();
	if (action === "setCrop" || action === "same" || action === "rejected")
		act(() => {
			controller.setCrop({ ...controller.getCrop()!, x: action === "same" ? controller.getCrop()!.x : 75 });
		});
	else if (action === "rotate") fireEvent.click(screen.getByText("Rotate"));
	else if (action === "flip") fireEvent.click(screen.getByText("Flip"));
	else if (action === "wheel") {
		fireEvent.wheel(target, { deltaY: -30, clientX: 500, clientY: 300 });
		await act(() => new Promise<void>((resolve) => setTimeout(resolve, 350)));
	} else if (action === "zoom") {
		const zoom = screen.getByLabelText("Zoom");
		fireEvent.input(zoom, { target: { value: "1.8" } });
		fireEvent.change(zoom);
	} else if (!["stop", "capture", "immediate"].includes(action))
		fireEvent.keyDown(keyTarget, { key: action === "cancel" || action === "blocked" ? "ArrowUp" : action });
	await act(settle);
	const previous = controller.getCrop();
	if (action === "blocked" || action === "cancel") expect(previous).toEqual(first);
	if (["ArrowUp", "rotate", "flip", "zoom", "wheel"].includes(action)) {
		expect(previous).not.toEqual(first);
		expect(commits).toHaveBeenCalled();
	}
	commits.mockClear();
	const clientY =
		end === "return" ? 100 : end === "release" ? (action === "blocked" ? (mode === "box" ? 40 : 180) : 82) : 65;
	if (end !== "release") await move(clientY);
	const released = controller.getCrop();
	if (end === "return") expect(released?.y).toBe(60);
	fireEvent.pointerUp(target, { ...down, clientY, buttons: 0 });
	await act(settle);
	fireEvent.pointerMove(target, { ...down, buttons: 0, clientY: 110 });
	await act(settle);
	expect(controller.getCrop()).toEqual(released);
	expect(document.querySelector("[data-dragging]")).toBeNull();
	if (end === "return") {
		expect(commits).not.toHaveBeenCalled();
		return;
	}
	expect(commits).toHaveBeenCalledExactlyOnceWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	if (mode === "frame" && (action === "capture" || action === "immediate")) {
		commits.mockClear();
		fireEvent.pointerDown(target, down);
		await move(135);
		fireEvent.pointerUp(target, { ...down, clientY: 135, buttons: 0 });
		await act(settle);
		expect(controller.getCrop()).not.toEqual(released);
		expect(commits).toHaveBeenCalledExactlyOnceWith(controller.getCrop(), expect.objectContaining({ reason: "drag" }));
	}
});

it.each(
	(["box", "frame"] as const).flatMap((mode) =>
		[true, false].flatMap((key) =>
			[true, false].flatMap((sync) =>
				[true, false].flatMap((pending) => [true, false].map((mouse) => ({ mode, key, sync, pending, mouse }))),
			),
		),
	),
)("separates $mode release from the next edit ($key,$sync,$pending,$mouse)", async ({
	mode,
	key,
	sync,
	pending,
	mouse,
}) => {
	const controller = createImageCropperController();
	const commits: number[] = [];
	let edit!: () => void;
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		edit = () => setCrop({ x: 100, y: 44, width: 800, height: mode === "frame" ? 480 : 496 });
		return (
			<ImageCropper
				controller={controller}
				src="/photo.png"
				mode={mode}
				crop={crop}
				onCropChange={setCrop}
				onCropCommit={(value, details) => {
					if (details.reason === "drag") commits.push(value.y);
				}}
				onMouseUp={() => {
					commits.push(44);
					if (sync) flushSync(edit);
					else edit();
				}}
				onPointerUp={mode === "box" ? (e) => e.nativeEvent.stopImmediatePropagation() : undefined}
			/>
		);
	}
	render(<Owner />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const target =
		mode === "box"
			? screen.getByRole("slider", { name: "Top edge" })
			: document.querySelector('[data-slot="image-cropper-viewport"]')!;
	fireEvent.pointerDown(target, down);
	fireEvent.pointerMove(target, { ...down, clientY: 82 });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
	if (key)
		fireEvent.keyDown(mode === "box" ? target : document.querySelector('[data-slot="image-cropper-selection"]')!, {
			key: "ArrowUp",
		});
	await act(settle);
	const move = () => fireEvent.pointerMove(target, { ...down, clientY: 79 });
	if (!pending) {
		move();
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
	}
	act(() => {
		if (pending) move();
		fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
		if (mouse) fireEvent.mouseUp(target);
		else if (sync) flushSync(edit);
		else edit();
	});
	await act(settle);
	expect(commits).toEqual([mode === "box" ? 39 : 77, ...(mouse ? [44] : [])]);
	expect(controller.getCrop()?.y).toEqual(44);
});

it.each([
	true,
	false,
])("waits for the final contact when the first finger lifts before a pinch (controlled=%s)", async (controlled) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<ImageCropper
				controller={controller}
				src="/photo.png"
				mode="frame"
				crop={controlled ? crop : undefined}
				defaultCrop={controlled ? undefined : crop}
				onCropChange={controlled ? setCrop : undefined}
				onCropCommit={commits}
			/>
		);
	}
	render(<Owner />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const viewport = document.querySelector('[data-slot="image-cropper-viewport"]')!;
	const first = { ...down, pointerType: "touch" };
	const second = { ...first, clientX: 545, pointerId: 2, isPrimary: false };
	commits.mockClear();
	fireEvent.pointerDown(viewport, first);
	fireEvent.pointerDown(viewport, second);
	fireEvent.pointerUp(viewport, { ...first, buttons: 0 });
	expect(commits).not.toHaveBeenCalled();
	fireEvent.pointerMove(viewport, { ...second, clientY: 79 });
	fireEvent.pointerUp(viewport, { ...second, clientY: 79, buttons: 0 });
	await act(settle);
	expect(controller.getCrop()?.y).toBe(77);
	expect(commits).toHaveBeenCalledExactlyOnceWith(
		controller.getCrop(),
		expect.objectContaining({ reason: "drag", event: expect.objectContaining({ pointerId: 2 }) }),
	);
});
