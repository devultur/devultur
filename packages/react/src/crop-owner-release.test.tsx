// @vitest-environment jsdom
import { type PointerEventHandler, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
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
const nextFrame = () =>
	act(async () => {
		await new Promise(requestAnimationFrame);
	});
async function release(preview: boolean) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const edge = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(edge, pointer);
	fireEvent.pointerMove(edge, { ...pointer, clientY: 82 });
	await nextFrame();
	fireEvent.keyDown(edge, { key: "ArrowUp" });
	await act(settle);
	fireEvent.pointerMove(edge, { ...pointer, clientY: 79 });
	if (preview) await nextFrame();
	fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	await act(settle);
	await nextFrame();
}

const locations = ["handle", "viewport", "root", "ancestor", "capture", "remove", "outer capture", "render"];
it.each(
	locations.flatMap((owner) =>
		[true, false].flatMap((stop) => [true, false].map((preview) => ({ owner, preview, stop }))),
	),
)("accepts the $owner edit (stop=$stop, preview=$preview)", async ({ owner, preview, stop }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const capture = owner === "capture" || owner === "remove";
		const update: PointerEventHandler<HTMLElement> = (event) => {
			events.push(capture ? "capture" : "up");
			if (stop) event.stopPropagation();
			setCrop({ x: 100, y: 44, width: 800, height: 496 });
		};
		return (
			<div
				onPointerUp={owner === "ancestor" ? update : undefined}
				onPointerUpCapture={owner === "outer capture" ? update : undefined}
			>
				<ImageCropper
					src="/photo.png"
					controller={controller}
					crop={crop}
					onCropChange={setCrop}
					onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
					render={
						owner === "capture" && crop.y === 44 ? (
							<section />
						) : (
							<div onPointerUp={owner === "render" ? update : undefined} />
						)
					}
					onPointerUpCapture={capture ? update : undefined}
					onPointerUp={capture ? () => events.push("bubble") : owner === "root" ? update : undefined}
				>
					<ImageCropperViewport onPointerUp={owner === "viewport" ? update : undefined}>
						<ImageCropperImage alt="Photo" />
						{(owner !== "remove" || crop.y !== 44) && (
							<SdkHandle position="n" onPointerUp={owner === "handle" ? update : undefined} />
						)}
					</ImageCropperViewport>
				</ImageCropper>
			</div>
		);
	}
	render(<Editor />);
	await release(preview);
	expect(controller.getCrop()).toMatchObject({ y: 44, height: 496 });
	const expected = owner === "capture" || owner === "remove" ? (stop ? ["capture"] : ["capture", "bubble"]) : ["up"];
	expect(events).toEqual(["step-key:41", ...expected, "drag:44"]);
});

const bubbleTargets = ["root", "render", "viewport", "handle", "custom handle", "keyed", "singleton", "expanded"];
it.each(
	bubbleTargets.flatMap((target) =>
		["remove", "replace", "add"].flatMap((edit) => [true, false].map((preview) => ({ target, edit, preview }))),
	),
)("uses the current $target handler after capture ($edit, preview=$preview)", async ({ target, edit, preview }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const changed = crop.y === 44;
		function handler(part: string) {
			if (part !== target || (changed ? edit === "remove" : edit === "add")) return;
			return () => {
				events.push(`bubble:${crop.y}`);
				if (!changed) setCrop({ ...crop, y: crop.y - 1, height: crop.height + 1 });
			};
		}
		const edge = (
			<SdkHandle
				key="edge"
				position="n"
				render={target === "custom handle" ? <div onPointerUp={handler("custom handle")} /> : undefined}
				onPointerUp={handler(["keyed", "singleton", "expanded"].includes(target) ? target : "handle")}
			/>
		);
		const decoration = <span key="decoration" />;
		const siblings = [decoration, edge];
		function handles() {
			if (target === "keyed") return changed ? siblings : [edge, decoration];
			if (target === "singleton") return changed ? edge : siblings;
			if (target === "expanded") return changed ? siblings : edge;
			return edge;
		}
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
				onPointerUpCapture={() => {
					events.push("capture");
					flushSync(() => setCrop({ x: 100, y: 44, width: 800, height: 496 }));
				}}
				render={<div onPointerUp={handler("render")} />}
				onPointerUp={handler("root")}
			>
				<ImageCropperViewport onPointerUp={handler("viewport")}>
					<ImageCropperImage alt="Photo" />
					{handles()}
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Editor />);
	await release(preview);
	const bubble = edit === "remove" ? [] : ["bubble:44"];
	expect(events).toEqual(["step-key:41", "capture", ...bubble, "drag:44"]);
	expect(controller.getCrop()).toMatchObject({ y: 44, height: 496 });
});
