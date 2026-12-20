// @vitest-environment jsdom
import { Children, type PointerEvent as ReactPointerEvent, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { moveEdge, nextFrame, pointer } from "./crop-test-release";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperImage, ImageCropperSelection, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const inputs = ["mouseup", "focusin", "focusout", "keyup", "pointercancel", "contextmenu"];
it.each(
	inputs.flatMap((input) => [true, false].flatMap((preview) => [41, 44].map((y) => ({ input, preview, y })))),
)("keeps $input at $y separate after a stopped release (preview=$preview)", async ({ input, preview, y }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		function handleEdit() {
			events.push("edit");
			setCrop({ x: 100, y, width: 800, height: 540 - y });
		}
		return (
			<div onPointerUp={() => events.push("ancestor")}>
				<ImageCropper
					controller={controller}
					crop={crop}
					src="/photo.png"
					onCropChange={setCrop}
					onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
					onPointerUp={(event) => event.nativeEvent.stopImmediatePropagation()}
					onMouseUp={input === "mouseup" ? handleEdit : undefined}
					onFocus={input === "focusin" ? handleEdit : undefined}
					onBlur={input === "focusout" ? handleEdit : undefined}
					onKeyUp={input === "keyup" ? handleEdit : undefined}
					onPointerCancel={input === "pointercancel" ? handleEdit : undefined}
					onContextMenu={input === "contextmenu" ? handleEdit : undefined}
				/>
			</div>
		);
	}
	render(<Editor />);
	const edge = await moveEdge(preview, events);
	act(() => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
		fireEvent(edge, new Event(input, { bubbles: true }));
	});
	await act(settle);
	await nextFrame();
	expect(controller.getCrop()?.y).toBe(y);
	expect(events).toEqual(["step-key:41", "ancestor", "drag:39", "edit"]);
});

const ownerScenarios = [true, false].flatMap((preview) =>
	[41, 43].flatMap((y) => [true, false].map((sync) => ({ preview, y, sync }))),
);
const stops = ["root", "jsx", "handle", "viewport", "selection"] as const;
it.each(
	stops.flatMap((part) =>
		(part === "root" ? [false] : [true, false]).flatMap((capture) =>
			ownerScenarios.map((scenario) => ({ ...scenario, part, capture })),
		),
	),
)("keeps the $part release at $y before the next render ($preview, $sync, $capture)", async ({
	part,
	capture,
	preview,
	y,
	sync,
}) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	let edit!: () => void;
	let observed!: ReactPointerEvent;
	let current!: EventTarget;

	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		edit = () => setCrop({ x: 100, y: 44, width: 800, height: 496 });
		function stop(event: ReactPointerEvent) {
			event.nativeEvent.stopImmediatePropagation();
			const select = () => setCrop({ x: 100, y, width: 800, height: 540 - y });
			if (part === "root") select();
			else flushSync(select);
		}
		const listeners = capture ? { onPointerUpCapture: stop } : { onPointerUp: stop };
		const read = (event: ReactPointerEvent) => {
			observed = event;
			current = event.currentTarget;
			events.push(`read:${controller.getCrop()?.y}`);
		};
		return (
			<div data-testid="owner" onPointerUp={capture ? undefined : read}>
				<ImageCropper
					src="/photo.png"
					controller={controller}
					crop={crop}
					onCropChange={setCrop}
					onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
					{...(part === "root" ? listeners : {})}
					render={part === "jsx" ? <div {...listeners} /> : undefined}
				>
					<ImageCropperViewport {...(part === "viewport" ? listeners : {})}>
						<ImageCropperImage alt="Photo" />
						<ImageCropperSelection {...(part === "selection" ? listeners : {})}>
							<SdkHandle position="n" {...(part === "handle" ? listeners : {})} />
						</ImageCropperSelection>
					</ImageCropperViewport>
				</ImageCropper>
			</div>
		);
	}
	render(<Owner />);
	const edge = await moveEdge(preview, events);
	act(() => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
		if (sync) flushSync(edit);
		else edit();
	});
	await act(settle);
	await nextFrame();
	if (!capture) {
		expect(current).toBe(screen.getByTestId("owner"));
		expect(observed.currentTarget).toBeNull();
		expect(Object.getOwnPropertyDescriptor(observed, "currentTarget")).toMatchObject({
			value: null,
			writable: true,
			configurable: true,
		});
	}
	expect(controller.getCrop()?.y).toBe(44);
	expect(events).toEqual(["step-key:41", ...(capture ? [] : [`read:${y}`]), ...(y === 41 ? [] : ["drag:43"])]);
});

it.each(
	["data", "children"].flatMap((prop) => [true, false].map((preview) => ({ prop, preview }))),
)("supplies the active $prop to the handle render ($preview)", async ({ prop, preview }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const changed = crop.y === 44;
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUpCapture={() => flushSync(() => setCrop({ x: 100, y: 44, width: 800, height: 496 }))}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<SdkHandle
						position="n"
						data-row={crop.y}
						render={(props) => {
							if (!changed) return <div {...props} />;
							const row = prop === "children" ? Children.only(props.children).props["data-row"] : props["data-row"];
							return (
								<div
									{...props}
									onPointerUp={() => {
										events.push(`row:${row}`);
										setCrop({ x: 100, y: row, width: 800, height: 540 - row });
									}}
								/>
							);
						}}
					>
						{changed && prop === "children" ? <span data-row={crop.y} /> : null}
					</SdkHandle>
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	const edge = await moveEdge(preview, events);
	fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	await act(settle);
	await nextFrame();
	expect(controller.getCrop()?.y).toBe(44);
	expect(events).toEqual(["step-key:41", "row:44", "drag:44"]);
});

it.each(
	["handle", "viewport", "selection", "forwarded"].flatMap((part) =>
		["default", "element", "function"].map((start) => ({ part, start })),
	),
)("keeps focus on the $part when switching away from $start", async ({ part, start }) => {
	const controller = createImageCropperController();
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const custom = (props: React.ComponentProps<"div">) => <div {...props} />;
		const Control = part === "forwarded" ? ForwardedHandle : SdkHandle;
		const alternate = start === "element" ? <div /> : undefined;
		const render = (crop.y === 59) !== (start === "function") ? custom : alternate;
		return (
			<ImageCropper src="/photo.png" crop={crop} onCropChange={setCrop} controller={controller}>
				<ImageCropperViewport render={part === "viewport" ? render : undefined}>
					<ImageCropperImage alt="Photo" />
					{part === "selection" ? (
						<ImageCropperSelection aria-label="Crop" render={render} />
					) : (
						<Control position="n" render={part === "handle" || part === "forwarded" ? render : undefined} />
					)}
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const name = part === "selection" ? "Crop" : "Top edge";
	const control = screen.getByRole("slider", { name });
	control.focus();
	for (const y of [59, 58]) {
		fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
		await act(settle);
		expect(controller.getCrop()?.y).toBe(y);
		expect(screen.getByRole("slider", { name })).toBe(control);
		expect(document.activeElement).toBe(control);
	}
});

const ForwardedHandle = (props: React.ComponentProps<typeof SdkHandle>) => <SdkHandle {...props} />;

it.each(
	["function", "element"].flatMap((mode) =>
		[true, false].flatMap((forward) => [false, true].map((preview) => ({ mode, preview, forward }))),
	),
)("delivers pointerup to a handle inside the $mode viewport render (preview=$preview, forward=$forward)", async ({
	mode,
	preview,
	forward,
}) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const select = (y: number) => setCrop({ x: 100, y, width: 800, height: 540 - y });
		function handleBubble() {
			events.push("bubble");
			select(45);
		}
		const Handle = forward ? ForwardedHandle : SdkHandle;
		const controls = (
			<>
				<ImageCropperImage alt="Photo" />
				<Handle
					position="n"
					onPointerUp={handleBubble}
					render={(props) => (crop.y === 44 ? <section {...props} /> : <div {...props} />)}
				/>
			</>
		);
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
				onPointerUpCapture={() => {
					events.push("capture");
					flushSync(() => select(44));
				}}
			>
				<ImageCropperViewport
					render={mode === "function" ? (props) => <div {...props}>{controls}</div> : <div>{controls}</div>}
				/>
			</ImageCropper>
		);
	}
	render(<Owner />);
	const edge = await moveEdge(preview, events);
	fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	await act(settle);
	await nextFrame();
	expect(events).toEqual(["step-key:41", "capture", "bubble", "drag:45"]);
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
});
