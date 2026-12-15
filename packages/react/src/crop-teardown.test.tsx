// @vitest-environment jsdom

import { startTransition, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { afterEach, expect, it, vi } from "vitest";
import { ImageCropper, type ImageCropperProps } from "./index";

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
