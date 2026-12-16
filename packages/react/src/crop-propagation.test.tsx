// @vitest-environment jsdom
import { useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, expect, it, vi } from "vitest";
import { ImageCropper, type ImageCropperProps } from "./index";
import { ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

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
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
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
