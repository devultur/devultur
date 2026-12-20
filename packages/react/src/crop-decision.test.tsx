// @vitest-environment jsdom

import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame, second, snapped } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["png"], "picture.png")) }));
beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});
async function confirm(y: number, width = 800) {
	fireEvent.click(screen.getByRole("button", { name: "Crop image" }));
	await act(settle);
	expect(cropImage).toHaveBeenCalledWith("/a", expect.objectContaining({ y, width }), expect.anything());
}
const modes = ["box", "frame"] as const;
it.each(
	modes.flatMap((mode) =>
		["photo", "ancestor", "document"].flatMap((handler) =>
			[false, true].flatMap((key) => [false, true].map((sync) => ({ mode, handler, key, sync }))),
		),
	),
)("decision $mode $handler key=$key sync=$sync", async ({ mode, handler, key, sync }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	let edit!: () => void;
	function Owner() {
		const [src, setSrc] = useState("/a");
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		edit = () => setCrop({ ...initial, y: 44 });
		const stop = useCallback((event: Event) => {
			event.stopImmediatePropagation();
			flushSync(() => setCrop({ ...initial, y: 43 }));
			events.push(`seen:${controller.getCrop()?.y}`);
		}, []);
		useEffect(() => {
			if (handler !== "document") return;
			document.addEventListener("pointerup", stop);
			return () => document.removeEventListener("pointerup", stop);
		}, [stop]);
		const handleUp = (event: ReactPointerEvent) => {
			if (handler === "ancestor") return stop(event.nativeEvent);
			if (handler !== "photo") return;
			const replace = () => {
				setSrc("/b");
				edit();
			};
			if (sync) flushSync(replace);
			else replace();
		};
		return (
			<div onPointerUp={handleUp}>
				<ImageCropper
					mode={mode}
					src={src}
					controller={controller}
					crop={crop}
					onCropChange={setCrop}
					onCrop={vi.fn()}
					onCropCommit={(value, details) => {
						if (details.reason === "drag") events.push(`${src}:${value.y}`);
					}}
				/>
			</div>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	fireEvent.pointerDown(target, down);
	fireEvent.pointerMove(target, { ...down, clientY: 82 });
	await nextFrame();
	if (key)
		fireEvent.keyDown(mode === "box" ? target : screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	await act(settle);
	act(() => {
		fireEvent.pointerMove(target, { ...down, clientY: 79 });
		fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
		if (handler !== "photo") {
			if (sync) flushSync(edit);
			else edit();
		}
	});
	await act(settle);
	expect(events).toEqual(handler === "photo" ? [] : ["seen:43", "/a:43"]);
	if (handler !== "photo") await confirm(44);
});
const actions = ["cell", "return", "step", "stop", "cancel", "rotate", "flip", "same", "zoom"] as const;
it.each(
	actions.flatMap((action) => [true, false].map((primaryFirst) => ({ action, primaryFirst }))),
)("decision handoff $action primary first=$primaryFirst", async ({ action, primaryFirst }) => {
	const controller = createImageCropperController();
	const commits: number[] = [];
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				mode="frame"
				src="/a"
				controller={controller}
				crop={crop}
				onCrop={vi.fn()}
				onPointerUpCapture={action === "stop" ? (e) => e.stopPropagation() : undefined}
				onCropChange={(next, details) => {
					if (action === "cancel" && details.reason === "step-key") return details.cancel();
					if (action === "cell" || action === "return") {
						const y = next.y === 60 ? 64 : 70;
						return setCrop((previous) => (previous?.y === y ? previous : { ...next, y }));
					}
					setCrop(next);
				}}
				onCropCommit={(next, details) => {
					if (details.reason === "drag") commits.push(next.y);
				}}
			/>
		);
	}
	render(<Owner />);
	const viewport = await load("frame");
	const lifted = primaryFirst ? down : second;
	const active = primaryFirst ? second : down;
	fireEvent.pointerDown(viewport, down);
	fireEvent.pointerDown(viewport, second);
	fireEvent.pointerUp(viewport, { ...lifted, buttons: 0 });
	expect(commits).toEqual([]);
	fireEvent.pointerMove(viewport, { ...active, clientY: 79 });
	await act(settle);
	if (action === "step" || action === "cancel")
		fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	if (action === "rotate")
		act(() => {
			controller.rotate();
		});
	if (action === "flip")
		act(() => {
			controller.flip();
		});
	if (action === "same")
		act(() => {
			controller.setCrop(controller.getCrop()!);
		});
	if (action === "zoom")
		act(() => {
			controller.setZoom(2);
		});
	await act(settle);
	const clientY = action === "return" ? 100 : 78;
	fireEvent.pointerMove(viewport, { ...active, clientY });
	await act(settle);
	fireEvent.pointerUp(viewport, { ...active, clientY, buttons: 0 });
	await act(settle);
	const y = action === "return" ? 64 : action === "cell" ? 70 : 78;
	expect(document.querySelector("[data-dragging]")).toBeNull();
	expect(commits).toEqual([y]);
	await confirm(y);
});
it.each(
	["slider", "wheel", "imperative"].flatMap((kind) => [true, false].map((back) => ({ kind, back }))),
)("decision zoom $kind return=$back", async ({ kind, back }) => {
	const controller = createImageCropperController();
	const commits: number[] = [];
	let count = 0;
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				mode="frame"
				src="/a"
				crop={crop}
				controller={controller}
				onCrop={vi.fn()}
				onCropChange={() => {
					count++;
					const accepted = back && count === 2 ? initial : snapped;
					flushSync(() => setCrop(accepted));
				}}
				onCropCommit={(value) => commits.push(value.width)}
			/>
		);
	}
	render(<Owner />);
	const viewport = await load("frame");
	const slider = document.querySelector('[data-slot="image-cropper-zoom"]')!;
	for (const value of ["1.7", "1.8"]) {
		if (kind === "wheel") fireEvent.wheel(viewport, { deltaY: -30, clientX: 500, clientY: 300 });
		if (kind === "slider") fireEvent.input(slider, { target: { value } });
		if (kind === "imperative")
			act(() => {
				controller.setZoom(Number(value));
			});
		await act(settle);
	}
	if (kind === "slider") fireEvent.change(slider);
	if (kind === "wheel") await act(() => new Promise<void>((resolve) => setTimeout(resolve, 360)));
	await act(settle);
	expect(count).toBe(2);
	expect(commits).toEqual(kind === "imperative" ? (back ? [600, 800] : [600]) : back ? [] : [600]);
	await confirm(back ? 60 : 120, back ? 800 : 600);
});
