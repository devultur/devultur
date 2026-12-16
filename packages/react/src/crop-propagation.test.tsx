// @vitest-environment jsdom
import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ImageCropper, type ImageCropperProps } from "./index";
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

async function startResize(commits: string[]) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	commits.length = 0;
	const edge = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(edge, pointer);
	fireEvent.pointerMove(document, { ...pointer, clientY: 82 });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
	fireEvent.keyDown(edge, { key: "ArrowUp" });
	await act(settle);
	return edge;
}

it.each([
	"stop",
	"capture",
	"sync",
	"sync capture",
	"handle",
	"root",
	"both capture",
	"both handle",
	"both root stop",
	"handle stop",
	"root stop",
])("delivers a single controlled release before closing (%s)", async (mode) => {
	const commits: string[] = [];
	const close = vi.fn();
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		const [visible, setVisible] = useState(true);
		const handleRelease: React.PointerEventHandler<HTMLElement> = (event) => {
			close();
			if (mode.includes("stop") || mode.includes("capture") || mode === "sync") event.stopPropagation();
			if (mode.includes("sync")) flushSync(() => setVisible(false));
			else setVisible(false);
		};
		return (
			<>
				<output data-testid="parent">{crop?.y}</output>
				{visible && (
					<ImageCropper
						src="/photo.png"
						crop={crop}
						onCropChange={setCrop}
						onPointerUp={mode === "both capture" ? vi.fn() : mode.includes("capture") ? undefined : handleRelease}
						onPointerUpCapture={mode.includes("capture") ? handleRelease : mode.includes("both") ? vi.fn() : undefined}
						onCropCommit={(value, details) => commits.push(`${details.reason}:${value.y}`)}
						render={mode.includes("root") && crop!.y < 40 ? <section /> : <div />}
					>
						<ImageCropperViewport>
							<ImageCropperImage alt="Photo" />
							{(!mode.includes("handle") || crop!.y >= 40) && <SdkHandle position="n" />}
						</ImageCropperViewport>
					</ImageCropper>
				)}
			</>
		);
	}
	render(<Editor />);
	const edge = await startResize(commits);
	expect(screen.getByTestId("parent").textContent).toBe("41");
	act(() => {
		fireEvent.pointerMove(edge, { ...pointer, clientY: 79 });
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	});
	await act(settle);
	expect(close).toHaveBeenCalledOnce();
	expect(screen.queryByRole("img")).toBeNull();
	expect(commits).toEqual(["step-key:41", "drag:39"]);
	expect(screen.getByTestId("parent").textContent).toBe("39");
});

const closingHandlers = [
	{ owner: "ancestor" },
	{ owner: "render" },
	{ owner: "viewport" },
	{ owner: "ancestor", stop: true },
	{ owner: "render", stop: true },
	...["accept", "accept without preview", "replace in change", "replace in capture", "edit parent on close"].flatMap(
		(decision) => [false, true].map((sync) => ({ owner: "capture", decision, sync })),
	),
];
it.each(
	closingHandlers.flatMap(({ owner, ...settings }) =>
		["handle", "root"].map((change) => ({ owner, change, stop: false, sync: false, decision: "accept", ...settings })),
	),
)("delivers $owner closure on $change ($decision, sync=$sync, stop=$stop)", async ({
	owner,
	change,
	decision,
	sync,
	stop,
}) => {
	const commits: string[] = [];
	const close = vi.fn();
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		const [visible, setVisible] = useState(true);
		const capture = owner === "capture";
		function handleClose(event: React.PointerEvent) {
			close();
			if (stop) event.stopPropagation();
			if (decision === "edit parent on close") setCrop({ x: 100, y: 44, width: 800, height: 496 });
			if (decision === "replace in capture") flushSync(() => setCrop({ x: 100, y: 44, width: 800, height: 496 }));
			if (sync) flushSync(() => setVisible(false));
			else setVisible(false);
		}
		const Root = change === "root" && crop!.y < 40 ? "section" : "div";
		return (
			<div onPointerUp={owner === "ancestor" ? handleClose : undefined}>
				<output data-testid="parent">{crop?.y}</output>
				{visible && (
					<ImageCropper
						src="/photo.png"
						crop={crop}
						onCropChange={(next) =>
							setCrop(decision === "replace in change" && next.y === 39 ? { ...next, y: 44, height: 496 } : next)
						}
						onPointerUp={capture ? () => {} : undefined}
						onPointerUpCapture={capture ? handleClose : undefined}
						onCropCommit={(value, details) => commits.push(`${details.reason}:${value.y}`)}
						render={<Root onPointerUp={owner === "render" ? handleClose : undefined} />}
					>
						<ImageCropperViewport onPointerUp={owner === "viewport" ? handleClose : undefined}>
							<ImageCropperImage alt="Photo" />
							{(change !== "handle" || crop!.y >= 40) && <SdkHandle position="n" />}
						</ImageCropperViewport>
					</ImageCropper>
				)}
			</div>
		);
	}
	render(<Editor />);
	const edge = await startResize(commits);
	if (decision !== "accept without preview") {
		fireEvent.pointerMove(document, { ...pointer, clientY: 95 });
		await act(async () => {
			await new Promise(requestAnimationFrame);
		});
		expect(screen.getByTestId("parent").textContent).toBe("55");
	}
	act(() => {
		fireEvent.pointerMove(edge, { ...pointer, clientY: 79 });
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	});
	await act(settle);
	expect(close).toHaveBeenCalledOnce();
	expect(screen.queryByRole("img")).toBeNull();
	// A parent-only edit batched with unmount never becomes a crop prop.
	const expected = decision === "replace in capture" || decision === "replace in change" ? 44 : 39;
	expect(commits).toEqual(["step-key:41", `drag:${expected}`]);
	expect(screen.getByTestId("parent").textContent).toBe(String(decision === "edit parent on close" ? 44 : expected));
});

it.each(["press", "blur", "Escape", "none"])("finishes a stopped release before the next event (%s)", async (mode) => {
	const commits: string[] = [];
	const released = vi.fn();
	function Editor() {
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<>
				<output data-testid="parent">{crop?.y}</output>
				<ImageCropper
					src="/photo.png"
					crop={crop}
					onCropChange={setCrop}
					onPointerUp={(event) => {
						released();
						event.stopPropagation();
					}}
					onCropCommit={(value, details) => commits.push(`${details.reason}:${value.y}`)}
				/>
			</>
		);
	}
	render(<Editor />);
	const edge = await startResize(commits);
	expect(screen.getByTestId("parent").textContent).toBe("41");
	act(() => {
		fireEvent.pointerMove(edge, { ...pointer, clientY: 79 });
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
		if (mode === "press") {
			fireEvent.pointerDown(edge, pointer);
			fireEvent.pointerCancel(document, pointer);
		}
		if (mode === "Escape") fireEvent.keyDown(document, { key: "Escape" });
		if (mode === "blur") fireEvent.blur(window);
	});
	await act(settle);
	expect(released).toHaveBeenCalledOnce();
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
	expect(commits).toEqual(["step-key:41", "drag:39"]);
	expect(screen.getByTestId("parent").textContent).toBe("39");
});
