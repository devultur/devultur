// @vitest-environment jsdom
import { useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { down, initial, load, nextFrame, snapped } from "./crop-test-input";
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
const commands = ["key", "+", "r", "translate", "zoom", "rotate"] as const;
type Command = (typeof commands)[number];
function execute(controller: ReturnType<typeof createImageCropperController>, command: Command) {
	if (command === "zoom") return controller.setZoom(2);
	if (command === "rotate") return controller.rotate();
	return controller.setCrop({ ...initial, y: 43 });
}
it.each(
	modes.flatMap((mode) =>
		commands.flatMap((command) =>
			["normal", "cancel", "round-trip"].map((replacement) => ({ mode, command, replacement })),
		),
	),
)("ledger discards a $mode command after replacing the source in $command ($replacement)", async ({
	mode,
	command,
	replacement,
}) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	function Owner() {
		const [src, setSrc] = useState("/a");
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		return (
			<ImageCropper
				src={src}
				crop={crop}
				controller={controller}
				mode={mode}
				onCropChange={(_, details) => {
					if (replacement === "cancel") details.cancel();
					const replace = () => {
						setSrc("/b");
						setCrop(snapped);
					};
					if (replacement === "round-trip") {
						flushSync(replace);
						flushSync(() => setSrc("/a"));
					} else replace();
				}}
				onCropCommit={(next, details) => commits(src, next, details)}
			/>
		);
	}
	render(<Owner />);
	const target = await load(mode);
	if (["key", "+", "r"].includes(command))
		fireEvent.keyDown(mode === "frame" ? screen.getByRole("slider", { name: "Crop" }) : target, {
			key: command === "key" ? "ArrowUp" : command,
		});
	else
		act(() => {
			execute(controller, command);
		});
	await act(settle);
	expect(controller.getCrop()).toMatchObject(snapped);
	expect(commits).not.toHaveBeenCalled();
});
it.each(
	modes.flatMap((mode) =>
		(["translate", "rotate", "zoom"] as const).flatMap((command) =>
			[false, true].flatMap((layout) => [false, true].map((snap) => ({ mode, command, layout, snap }))),
		),
	),
)("ledger accepts $mode $command in an effect layout=$layout snap=$snap", async ({ mode, command, layout, snap }) => {
	const controller = createImageCropperController();
	const commits = vi.fn();
	const warn = vi.spyOn(console, "error").mockImplementation(() => {});
	const useOwnerEffect = layout ? useLayoutEffect : useEffect;
	let accepted = false;
	function Owner({ ready }: { ready: boolean }) {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		useOwnerEffect(() => {
			if (ready) accepted = execute(controller, command);
		}, [ready]);
		return (
			<ImageCropper
				src="/a"
				crop={crop}
				mode={mode}
				controller={controller}
				onCropChange={(next) => setCrop(snap ? { ...next, y: Math.floor(next.y / 16) * 16 } : next)}
				onCropCommit={commits}
			/>
		);
	}
	const view = render(<Owner ready={false} />);
	await load(mode);
	view.rerender(<Owner ready />);
	await act(settle);
	expect(accepted).toBe(true);
	expect(commits).toHaveBeenCalledExactlyOnceWith(
		controller.getCrop(),
		expect.objectContaining({ reason: "imperative" }),
	);
	expect(warn.mock.calls.flat().join()).not.toContain("flushSync");
});
const paths = ["pointer-first", "zoom-first", "round-trip", "zoom-settled"] as const;
it.each(
	["wheel", "slider"].flatMap((kind) => paths.map((path) => ({ kind, path }))),
)("ledger separates $kind from $path", async ({ kind, path }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	let replace!: () => void;
	function Owner() {
		const [src, setSrc] = useState("/a");
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>(initial);
		replace = () => {
			setSrc((current) => (current === "/a" ? "/b" : "/a"));
			setCrop(snapped);
		};
		return (
			<ImageCropper
				src={src}
				crop={crop}
				mode="frame"
				controller={controller}
				onCropChange={setCrop}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
			/>
		);
	}
	render(<Owner />);
	const target = await load("frame");
	const slider = screen.getByLabelText(/Zoom/i);
	async function pan() {
		fireEvent.pointerDown(target, down);
		fireEvent.pointerMove(target, { ...down, clientY: 79 });
		await nextFrame();
	}
	async function finish() {
		if (kind === "slider") fireEvent.change(slider);
		else await act(() => new Promise<void>((resolve) => setTimeout(resolve, 350)));
		await act(settle);
	}
	if (path === "pointer-first" || path === "zoom-settled") await pan();
	if (kind === "wheel") fireEvent.wheel(target, { deltaY: -30, clientX: 500, clientY: 300 });
	else fireEvent.input(slider, { target: { value: "1.8" } });
	await act(settle);
	const zoomed = controller.getCrop()!;
	if (path === "zoom-settled") {
		await finish();
		fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
		await act(settle);
		expect(events).toEqual([`${kind === "wheel" ? "wheel" : "zoom-input"}:${zoomed.y}`]);
	} else if (path === "pointer-first") {
		fireEvent.pointerUp(target, { ...down, clientY: 79, buttons: 0 });
		await finish();
		expect(events).toEqual([`drag:${zoomed.y}`]);
	} else if (path === "round-trip") {
		act(replace);
		await act(settle);
		act(replace);
		await act(settle);
		await finish();
		expect(events).toEqual([]);
	} else {
		await pan();
		await finish();
		fireEvent.pointerCancel(target, { ...down, buttons: 0 });
		await act(settle);
		expect(controller.getCrop()).toEqual(zoomed);
		expect(events).toEqual([`${kind === "wheel" ? "wheel" : "zoom-input"}:${zoomed.y}`]);
	}
});
