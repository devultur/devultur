// @vitest-environment jsdom
import { memo, type PointerEventHandler, useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperHandle, ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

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
const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
async function release(preview: boolean, afterRelease?: () => void) {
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
	act(() => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
		afterRelease?.();
	});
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

function ForwardedHandle(props: React.ComponentProps<typeof SdkHandle>) {
	return <SdkHandle {...props} />;
}
const customHandles: Record<string, React.ComponentType<React.ComponentProps<typeof SdkHandle>>> = {
	forwarded: ForwardedHandle,
	"memo handle": memo(ImageCropperHandle),
	"memo sdk": memo(SdkHandle),
};
const handleTargets = ["forwarded", "handle", "custom handle", "function handle", "memo handle", "memo sdk"];
const bubbleTargets = ["root", "render", "viewport", ...handleTargets, "keyed", "singleton", "expanded"];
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
		const Handle = customHandles[target] ?? SdkHandle;
		const edge = (
			<Handle
				key="edge"
				position="n"
				render={
					target === "forwarded" || target === "function handle" || target.startsWith("memo") ? (
						(props) => <div {...props} onPointerUp={handler(target)} />
					) : target === "custom handle" ? (
						<div onPointerUp={handler("custom handle")} />
					) : undefined
				}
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

const phases = ["capture", "bubble", "document", "control"];
it.each(
	phases.flatMap((phase) => [41, 44].flatMap((y) => [false, true].map((preview) => ({ phase, y, preview })))),
)("honors the edit to y=$y after stopping $phase (preview=$preview)", async ({ phase, y, preview }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const handleRelease = useCallback((event: PointerEvent) => {
			events.push("up");
			if (phase === "control") event.stopPropagation();
			else event.stopImmediatePropagation();
			setCrop({ x: 100, y, width: 800, height: 540 - y });
		}, []);
		useEffect(() => {
			if (phase !== "document") return;
			document.addEventListener("pointerup", handleRelease);
			return () => document.removeEventListener("pointerup", handleRelease);
		}, [handleRelease]);
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUpCapture={phase === "capture" ? (e) => handleRelease(e.nativeEvent) : undefined}
				onPointerUp={phase === "bubble" || phase === "control" ? (e) => handleRelease(e.nativeEvent) : undefined}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
			/>
		);
	}
	render(<Editor />);
	await release(preview);
	expect(controller.getCrop()).toMatchObject({ y, height: 540 - y });
	expect(events).toEqual(y === 41 ? ["step-key:41", "up"] : ["step-key:41", "up", "drag:44"]);
});

it.each([true, false])("separates immediate stop from a later parent edit (preview=%s)", async (preview) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	let edit!: () => void;
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		edit = () => setCrop({ x: 100, y: 44, width: 800, height: 496 });
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUp={(event) => event.nativeEvent.stopImmediatePropagation()}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
			/>
		);
	}
	render(<Editor />);
	await release(preview, () => edit());
	expect(controller.getCrop()).toMatchObject({ y: 44, height: 496 });
	expect(events).toEqual(["step-key:41", "drag:39"]);
});

const boundaries = ["bubble", "capture", "document", "ancestor", "bubble-immediate", "capture-immediate"];
it.each(
	boundaries.flatMap((location) => [true, false].flatMap((preview) => [41, 44].map((y) => ({ location, preview, y })))),
)("separates $location from the next event at $y (preview=$preview)", async ({ location, preview, y }) => {
	const commits: string[] = [];
	const controller = createImageCropperController();
	const separate = location === "document" || location === "ancestor";
	const next = { x: 100, y, width: 800, height: 540 - y };

	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		useEffect(() => {
			if (location !== "document") return;
			const stop = (event: PointerEvent) => event.stopImmediatePropagation();
			document.addEventListener("pointerup", stop);
			return () => document.removeEventListener("pointerup", stop);
		}, []);
		const stopNative: PointerEventHandler<HTMLElement> = (event) =>
			location.endsWith("immediate")
				? event.nativeEvent.stopImmediatePropagation()
				: event.nativeEvent.stopPropagation();
		return (
			<div
				onPointerUp={
					location === "ancestor"
						? (event) => event.nativeEvent.stopImmediatePropagation()
						: location.startsWith("bubble")
							? () => setCrop(next)
							: undefined
				}
			>
				<ImageCropper
					src="/photo.png"
					crop={crop}
					controller={controller}
					onCropChange={setCrop}
					onPointerUpCapture={location.startsWith("capture") ? stopNative : undefined}
					onPointerUp={location.startsWith("bubble") ? stopNative : undefined}
					onDoubleClick={() => setCrop(next)}
					onCropCommit={(value, details) => commits.push(`${details.reason}:${value.y}`)}
				>
					<ImageCropperViewport onPointerUpCapture={location.startsWith("capture") ? () => setCrop(next) : undefined}>
						<ImageCropperImage alt="Photo" />
						<SdkHandle position="n" />
					</ImageCropperViewport>
				</ImageCropper>
			</div>
		);
	}
	render(<Editor />);
	const doubleClick = () => fireEvent.doubleClick(screen.getByRole("slider", { name: "Top edge" }));
	await release(preview, separate ? doubleClick : undefined);
	expect(controller.getCrop()).toMatchObject(next);
	const expected = separate ? ["drag:39"] : y === 41 ? [] : ["drag:44"];
	expect(commits).toEqual(["step-key:41", ...expected]);
});
