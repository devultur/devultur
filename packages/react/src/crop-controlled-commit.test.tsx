// @vitest-environment jsdom

import { useState } from "react";
import { flushSync } from "react-dom";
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

async function move(clientY: number, pointerType = "mouse") {
	fireEvent.pointerMove(document, { ...pointer, clientY, pointerType });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

const corrections = ["step-key", "drag", "imperative"] as const;
it.each(
	corrections.flatMap((reason) =>
		(reason === "step-key" ? [null, 81, 84, 95] : [null]).map((clientY) => ({ reason, clientY })),
	),
)("uses the owner's rendered $reason selection at $clientY", async ({ reason, clientY }) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const commits: string[] = [];
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCrop={vi.fn()}
				onCropChange={(value, details) => {
					if (details.reason !== reason) return setCrop(value);
					const accepted = { ...value, y: 44, height: 496 };
					if (reason === "drag") return setCrop(accepted);
					flushSync(() => setCrop(accepted));
				}}
				onCropCommit={(value, details) => commits.push(`${details.reason}:${value.y}`)}
			/>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	commits.length = 0;
	if (reason === "imperative") {
		act(() => {
			controller.setCrop({ x: 100, y: 41, width: 800, height: 499 });
		});
	} else {
		const top = screen.getByRole("slider", { name: "Top edge" });
		fireEvent.pointerDown(top, pointer);
		await move(82);
		if (reason === "step-key") fireEvent.keyDown(top, { key: "ArrowUp" });
		await act(settle);
		expect(controller.getCrop()).toMatchObject({ y: 44, height: 496 });
		if (clientY !== null) await move(clientY);
		fireEvent.pointerUp(document, { ...pointer, clientY: clientY ?? 82, buttons: 0 });
	}
	await act(settle);
	const y = clientY === null ? 44 : clientY - 40;
	const expected = [`${reason}:44`];
	if (y !== 44) expected.push(`drag:${y}`);
	expect(commits).toEqual(expected);
	expect(controller.getCrop()).toMatchObject({ y, height: 540 - y });
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith(
		"/photo.png",
		expect.objectContaining({ y, height: 540 - y }),
		expect.anything(),
	);
});

it.each(
	(["box", "frame"] as const).flatMap((mode) =>
		[true, false].flatMap((close) =>
			["single", "same-cell", "return", "origin", "plain-return"].flatMap((path) =>
				[false, true].map((pending) => ({ mode, close, path, pending })),
			),
		),
	),
)("commits the visible $mode grid correction $path (close=$close, pending=$pending)", async ({
	mode,
	close,
	path,
	pending,
}) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const controller = createImageCropperController();
	const commits: number[] = [];
	const proposals: number[] = [];
	function Owner() {
		const [open, setOpen] = useState(true);
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		if (!open) return <output>{crop?.y}</output>;
		return (
			<ImageCropper
				onPointerUp={close ? () => setOpen(false) : undefined}
				mode={mode}
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCrop={vi.fn()}
				onCropChange={(next, details) => {
					if (details.reason !== "drag") return setCrop(next);
					proposals.push(next.y);
					if (path === "plain-return") return setCrop(next);
					const y = path === "origin" ? 60 : path === "return" && next.y === 60 ? 64 : Math.floor(next.y / 10) * 10;
					setCrop((previous) =>
						previous?.y === y ? previous : { ...next, y, height: mode === "box" ? 540 - y : next.height },
					);
				}}
				onCropCommit={(value, details) => {
					if (details.reason === "drag") commits.push(value.y);
				}}
			/>
		);
	}
	render(<Owner />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const target =
		mode === "frame"
			? document.querySelector('[data-slot="image-cropper-viewport"]')!
			: screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(target, pointer);
	const clientY = path.endsWith("return") ? 100 : path === "same-cell" ? 78 : 79;
	async function moveAndWait(y: number) {
		fireEvent.pointerMove(target, { ...pointer, clientY: y });
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
		await act(settle);
	}
	if (clientY !== 79) await moveAndWait(79);
	if (!pending) await moveAndWait(clientY);
	act(() => {
		if (pending) fireEvent.pointerMove(target, { ...pointer, clientY });
		fireEvent.pointerUp(target, { ...pointer, clientY, buttons: 0 });
	});
	await act(settle);
	const y = path === "origin" || path === "plain-return" ? 60 : path === "return" ? 64 : mode === "frame" ? 70 : 30;
	const accepted = { y, height: mode === "frame" ? 480 : 540 - y };
	expect(proposals.length).toBeGreaterThan(0);
	if (!close) expect(controller.getCrop()).toMatchObject(accepted);
	expect(commits).toEqual(y === 60 ? [] : [y]);
	if (close) {
		expect(screen.getByRole("status").textContent).toBe(String(accepted.y));
		expect(cropImage).not.toHaveBeenCalled();
		return;
	}
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith(
		"/photo.png",
		expect.objectContaining({ y: accepted.y, height: accepted.height }),
		expect.anything(),
	);
});
