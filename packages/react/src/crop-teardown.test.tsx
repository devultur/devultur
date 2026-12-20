// @vitest-environment jsdom

import { startTransition, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { ImageCropper, type ImageCropperProps } from "./index";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn(async () => new File(["crop"], "test.png")) }));

afterEach(() => {
	vi.clearAllMocks();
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
async function move(clientY: number) {
	fireEvent.pointerMove(document, { ...pointer, clientY });
	await act(async () => {
		await new Promise(requestAnimationFrame);
	});
}

it.each([
	"unmount",
	"synchronous unmount",
	"next gesture",
	"next gesture after render",
])("commits a released crop exactly once before %s", async (end) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const events: string[] = [];
	let resolve!: () => void;
	const save = new Promise<void>((finish) => {
		resolve = finish;
	});
	function Editor() {
		const [visible, setVisible] = useState(true);
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		if (!visible) return null;
		return (
			<ImageCropper
				src="/photo.png"
				crop={crop}
				onCropChange={setCrop}
				onPointerUp={() => {
					if (end === "unmount") setVisible(false);
					if (end === "synchronous unmount") flushSync(() => setVisible(false));
				}}
				onCropCommit={(value, details) => {
					events.push(`${details.reason}:${value.y}`);
					if (details.reason === "step-key")
						startTransition(async () => {
							await save;
						});
				}}
			/>
		);
	}
	render(<Editor />);
	try {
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
		const release = () => fireEvent.pointerUp(edge, { ...pointer, clientY: 95, buttons: 0 });
		function cancelNext() {
			fireEvent.pointerDown(edge, pointer);
			fireEvent.pointerMove(document, { ...pointer, clientY: 80 });
			fireEvent.pointerCancel(document, pointer);
		}
		if (end === "next gesture")
			act(() => {
				release();
				cancelNext();
			});
		else release();
		if (end === "next gesture after render") cancelNext();
		await act(settle);
		if (end.includes("unmount")) expect(screen.queryByRole("img")).toBeNull();
	} finally {
		await act(async () => {
			resolve();
			await save;
		});
	}
	expect(events).toEqual(["step-key:41", "drag:55"]);
});

it.each(
	["unmount", "next", "cancel", "Escape", "blur"].flatMap((end) =>
		[79, 81].flatMap((clientY) => [true, false].map((preview) => ({ end, clientY, preview }))),
	),
)("preserves release at $clientY before $end (preview=$preview)", async ({ end, clientY, preview }) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const events: string[] = [];
	function Editor() {
		const [visible, setVisible] = useState(true);
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<>
				<output data-testid="parent">{crop?.y}</output>
				{visible && (
					<ImageCropper
						src="/photo.png"
						crop={crop}
						onCropChange={setCrop}
						onCrop={vi.fn()}
						onPointerUp={() => {
							if (end === "unmount") setVisible(false);
						}}
						onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
					/>
				)}
			</>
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
	if (preview) await move(95);
	const last = { ...pointer, clientY };
	act(() => {
		fireEvent.pointerMove(document, last);
		fireEvent.pointerUp(edge, { ...last, buttons: 0 });
		if (end === "unmount") return;
		fireEvent.pointerDown(edge, pointer);
		if (end !== "next") fireEvent.pointerMove(document, { ...pointer, clientY: 80 });
		if (end === "Escape") fireEvent.keyDown(document, { key: "Escape" });
		else if (end === "blur") fireEvent.blur(window);
		else fireEvent.pointerCancel(document, pointer);
	});
	await act(settle);
	const y = clientY - 40;
	expect(events).toEqual(y === 41 ? ["step-key:41"] : ["step-key:41", "drag:39"]);
	expect(screen.getByTestId("parent").textContent).toBe(String(y));
	if (end === "unmount") return;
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
	["before", "after"].flatMap((when) =>
		["touch", "pen"].flatMap((pointerType) => [true, false].map((close) => ({ when, pointerType, close }))),
	),
)("ignores the $pointerType released $when the mouse threshold (close=$close)", async ({
	when,
	pointerType,
	close,
}) => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
	const commits = vi.fn();
	function Editor() {
		const [visible, setVisible] = useState(true);
		const [crop, setCrop] = useState<ImageCropperProps["crop"]>({ x: 100, y: 60, width: 800, height: 480 });
		if (!visible) return null;
		return (
			<ImageCropper
				src="/photo.png"
				crop={crop}
				onCropChange={setCrop}
				onCropCommit={commits}
				onPointerUp={(e) => {
					if (close && e.pointerId === 2) setVisible(false);
				}}
			/>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const edge = screen.getByRole("slider", { name: "Top edge" });
	const second = { ...pointer, pointerId: 2, pointerType };
	fireEvent.pointerDown(edge, pointer);
	if (when === "before") fireEvent.pointerDown(edge, second);
	await move(82);
	fireEvent.keyDown(edge, { key: "ArrowUp" });
	await move(95);
	commits.mockClear();
	if (when === "after") fireEvent.pointerDown(edge, second);
	fireEvent.pointerMove(document, { ...second, clientY: 62 });
	fireEvent.pointerUp(edge, { ...second, buttons: 0 });
	await act(settle);
	expect(commits).not.toHaveBeenCalled();
	if (close) {
		expect(screen.queryByRole("img")).toBeNull();
		return;
	}
	fireEvent.pointerUp(edge, { ...pointer, clientY: 95, buttons: 0 });
	await act(settle);
	expect(commits).toHaveBeenCalledOnce();
	expect(commits.mock.calls[0]![0]).toMatchObject({ y: 55, height: 485 });
	expect(commits.mock.calls[0]![1].event.pointerId).toBe(1);
});
