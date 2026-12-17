// @vitest-environment jsdom
import { useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame, second, snapped } from "./crop-test-input";
import { createImageCropperController, ImageCropper, type ImageCropperProps } from "./index";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const modes = ["box", "frame"] as const;
const controls = [false, true];
type Mode = (typeof modes)[number];
type Change = NonNullable<ImageCropperProps["onCropChange"]>;
async function editor(
	mode: Mode,
	controlled: boolean,
	change?: (...args: Parameters<Change>) => "cancel" | "swap" | "return" | undefined,
) {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		const [src, setSrc] = useState("a");
		return (
			<ImageCropper
				src={src}
				controller={controller}
				mode={mode}
				crop={controlled ? crop : undefined}
				defaultCrop={controlled ? undefined : initial}
				onCropChange={(next, details) => {
					const action = change?.(next, details);
					if (action === "cancel") return details.cancel();
					if (action) {
						flushSync(() => {
							setSrc("b");
							setCrop(snapped);
						});
						if (action === "return") flushSync(() => setSrc("a"));
						return;
					}
					if (controlled) setCrop(next);
				}}
				onCropCommit={(next, details) => events.push([src, details.reason, next.width, next.y].join(":"))}
			/>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	const slider = screen.queryByLabelText(/Zoom/i);
	async function zoom(kind: string) {
		if (kind === "wheel") fireEvent.wheel(target, { deltaY: -30, clientX: 500, clientY: 300 });
		else fireEvent.input(slider!, { target: { value: "1.8" } });
		await act(settle);
	}
	async function finish(kind: string) {
		if (kind === "wheel") await act(() => new Promise<void>((resolve) => setTimeout(resolve, 355)));
		else fireEvent.change(slider!);
		await act(settle);
	}
	return { controller, target, events, zoom, finish };
}
const inputs = ["wheel", "slider", "key", "translate", "rotate", "zoom"];
it.each(
	modes.flatMap((mode) =>
		controls.flatMap((controlled) =>
			inputs
				.filter((kind) => mode === "frame" || (kind !== "wheel" && kind !== "slider"))
				.flatMap((kind) => ["swap", "return"].map((action) => ({ mode, controlled, kind, action }))),
		),
	),
)("replaces a photo in $mode $controlled $kind $action", async ({ mode, controlled, kind, action }) => {
	const { controller, events, target, zoom, finish } = await editor(mode, controlled, () =>
		action === "swap" ? "swap" : "return",
	);
	if (kind === "key")
		fireEvent.keyDown(mode === "box" ? target : screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	else if (kind === "slider" || kind === "wheel") {
		await zoom(kind);
		await finish(kind);
	} else
		act(() => {
			if (kind === "rotate") controller.rotate();
			else if (kind === "translate") controller.setCrop({ ...initial, y: 43 });
			else controller.setZoom(2);
		});
	await act(settle);
	expect(events).toEqual([]);
	if (controlled) expect(controller.getCrop()).toMatchObject(snapped);
});
it.each(
	controls.flatMap((controlled) =>
		["wheel", "slider"].flatMap((kind) =>
			["key", "controller", "one", "two", "reverse"].map((action) => ({ controlled, kind, action })),
		),
	),
)("preserves zoom $controlled $kind $action", async ({ controlled, kind, action }) => {
	const { controller, events, target, zoom, finish } = await editor("frame", controlled, (_, details) =>
		["imperative", "step-key"].includes(details.reason) ? "cancel" : undefined,
	);
	const contacts =
		action === "one" ? [down] : action === "two" ? [down, second] : action === "reverse" ? [second, down] : [];
	if (contacts.length) fireEvent.pointerDown(target, down);
	if (contacts.length === 2) fireEvent.pointerDown(target, second);
	await zoom(kind);
	const active = controller.getCrop()!;
	if (action === "key") fireEvent.keyDown(screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	if (action === "controller")
		act(() => {
			controller.setCrop(snapped);
		});
	for (const contact of contacts) fireEvent.pointerUp(target, { ...contact, buttons: 0 });
	await finish(kind);
	expect(events).toEqual([`a:${kind === "wheel" ? "wheel" : "zoom-input"}:${active.width}:${active.y}`]);
	expect(controller.getCrop()).toEqual(active);
});
it.each(
	modes.flatMap((mode) =>
		controls.flatMap((controlled) =>
			["drag", "pinch", "wheel", "zoom-input", "image-load", "step-key"].flatMap((reason) =>
				controls.map((attached) => ({ mode, controlled, reason, attached })),
			),
		),
	),
)("command in active $mode $controlled $reason event=$attached", async ({ mode, controlled, reason, attached }) => {
	const { controller, target, events } = await editor(mode, controlled);
	fireEvent.pointerDown(target, down);
	fireEvent.pointerMove(target, { ...down, clientY: 79 });
	await nextFrame();
	const event = attached ? new KeyboardEvent("keydown", { key: "F1", bubbles: true }) : undefined;
	if (event) target.dispatchEvent(event);
	act(() => {
		controller.setCrop(
			{ ...(reason === "step-key" ? controller.getCrop()! : initial), y: 44 },
			{
				reason: reason as "drag" | "pinch" | "wheel" | "zoom-input" | "image-load" | "step-key",
				event: reason === "step-key" ? event : attached ? new PointerEvent("pointermove", down) : undefined,
			},
		);
	});
	await act(settle);
	fireEvent.pointerUp(target, { ...down, buttons: 0, clientY: 79 });
	await act(settle);
	expect(events).toEqual([`a:${reason}:800:44`]);
	expect(controller.getCrop()).toMatchObject({ x: 100, width: 800, y: 44 });
});
it.each(
	modes.flatMap((mode) =>
		["nested", "effect", "layout", "click"].flatMap((kind) =>
			(kind === "click" ? [false] : controls).map((zoom) => ({ mode, kind, zoom })),
		),
	),
)("orders $mode $kind zoom=$zoom", async ({ mode, kind, zoom }) => {
	const controller = createImageCropperController();
	const commits: string[] = [];
	const warn = vi.spyOn(console, "error").mockImplementation(() => {});
	const useOwnerEffect = kind === "effect" ? useEffect : useLayoutEffect;
	function run() {
		if (zoom) {
			controller.setZoom(2, { reason: "wheel", event: new WheelEvent("wheel") });
			return;
		}
		controller.setCrop({ ...initial, y: 43 });
		if (kind === "click") controller.flip();
	}
	function Owner({ ready }: { ready: boolean }) {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		useOwnerEffect(() => {
			if (ready) run();
		}, [ready]);
		return (
			<>
				<button type="button" onClick={run}>
					Apply
				</button>
				<ImageCropper
					mode={mode}
					src="a"
					controller={controller}
					crop={crop}
					onCropChange={(next, details) => {
						if ((zoom ? next.width === 500 : next.y === 43) && kind !== "click") {
							details.cancel();
							controller.setCrop(snapped);
							return;
						}
						setCrop(next);
					}}
					onCropCommit={(next) => commits.push(`${next.y}:${next.flipX}`)}
				/>
			</>
		);
	}
	const view = render(<Owner ready={false} />);
	await load(mode);
	if (kind === "effect" || kind === "layout") view.rerender(<Owner ready />);
	else fireEvent.click(screen.getByText("Apply"));
	await act(settle);
	expect(commits).toEqual(kind === "click" ? ["43:false", "43:true"] : ["120:false"]);
	expect(controller.getCrop()?.y).toBe(kind === "click" ? 43 : 120);
	expect(warn.mock.calls.flat().join()).not.toContain("flushSync");
});
it.each(
	modes.flatMap((mode) => controls.flatMap((key) => controls.map((capture) => ({ mode, key, capture })))),
)("invalidates release after a round trip $mode key=$key capture=$capture", async ({ mode, key, capture }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Owner() {
		const [src, setSrc] = useState("a");
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		function replace() {
			flushSync(() => setSrc("b"));
			flushSync(() => {
				setSrc("a");
				setCrop(snapped);
			});
			fireEvent.load(screen.getByRole("img"));
		}
		return (
			<ImageCropper
				src={src}
				mode={mode}
				crop={crop}
				controller={controller}
				onCropChange={setCrop}
				onPointerUpCapture={capture ? replace : undefined}
				onPointerUp={capture ? undefined : replace}
				onCropCommit={(_next, details) => events.push(details.reason)}
			/>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	fireEvent.pointerDown(target, down);
	fireEvent.pointerMove(target, { ...down, clientY: 82 });
	await nextFrame();
	if (key)
		fireEvent.keyDown(mode === "box" ? target : screen.getByRole("slider", { name: "Crop" }), { key: "ArrowUp" });
	fireEvent.pointerMove(target, { ...down, clientY: 79 });
	await nextFrame();
	events.length = 0;
	fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
	await act(settle);
	expect(controller.getCrop()).toMatchObject(snapped);
	expect(events).toEqual([]);
});
const ends = ["same", "cancel", "escape", "blur"] as const;
it.each(
	controls.flatMap((controlled) =>
		["wheel", "slider"].flatMap((kind) =>
			ends.flatMap((end) =>
				controls.flatMap((pair) => controls.map((settled) => ({ controlled, kind, end, pair, settled }))),
			),
		),
	),
)("stationary $end after $kind control=$controlled pair=$pair settled=$settled", async ({
	controlled,
	kind,
	end,
	pair,
	settled,
}) => {
	const { controller, events, target, zoom, finish } = await editor("frame", controlled);
	fireEvent.pointerDown(target, down);
	if (pair) fireEvent.pointerDown(target, second);
	await zoom(kind);
	const active = controller.getCrop()!;
	if (settled) await finish(kind);
	if (end === "same") {
		fireEvent.pointerMove(target, pair ? second : down);
		if (pair) fireEvent.pointerUp(target, { ...second, buttons: 0 });
		fireEvent.pointerUp(target, { ...down, buttons: 0 });
	}
	if (end === "cancel") fireEvent.pointerCancel(target, { ...down, buttons: 0 });
	if (end === "escape") fireEvent.keyDown(document, { key: "Escape" });
	if (end === "blur") window.dispatchEvent(new Event("blur"));
	if (!settled) await finish(kind);
	await act(settle);
	expect(controller.getCrop()).toEqual(active);
	expect(events).toEqual([`a:${kind === "wheel" ? "wheel" : "zoom-input"}:${active.width}:${active.y}`]);
});
