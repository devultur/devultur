import { act, fireEvent, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
export const down = {
	pointerId: 1,
	pointerType: "touch",
	isPrimary: true,
	clientX: 500,
	clientY: 100,
	button: 0,
	buttons: 1,
};
export const second = { ...down, clientX: 545, isPrimary: false, pointerId: 2 };
export const initial = { x: 100, y: 60, width: 800, height: 480 };
export const snapped = { x: 200, y: 120, width: 600, height: 360 };
type Mode = "frame" | "box";
export async function load(mode: Mode) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	return mode === "frame"
		? document.querySelector('[data-slot="image-cropper-viewport"]')!
		: screen.getByRole("slider", { name: "Top edge" });
}
export const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
