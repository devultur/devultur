import { act, fireEvent, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { expect } from "vitest";

export const pointer = {
	pointerId: 1,
	pointerType: "mouse",
	isPrimary: true,
	button: 0,
	buttons: 1,
	clientX: 500,
	clientY: 100,
};
export const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
export async function moveEdge(preview: boolean, events?: string[]) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	if (events) events.length = 0;
	const initial = screen.getByRole("slider", { name: /Top edge|Custom top edge/i });
	fireEvent.pointerDown(initial, pointer);
	fireEvent.pointerMove(initial, { ...pointer, clientY: 82 });
	await nextFrame();
	fireEvent.keyDown(initial, { key: "ArrowUp" });
	await act(settle);
	fireEvent.pointerMove(initial, { ...pointer, clientY: 79 });
	if (preview) await nextFrame();
	return initial;
}
export async function release(preview: boolean, enter = false) {
	const initial = await moveEdge(preview);
	if (enter) {
		expect(initial.tagName).toBe("DIV");
		fireEvent.pointerEnter(initial, { ...pointer, clientY: 79 });
	}
	const edge = screen.getByRole("slider", { name: /Top edge|Custom top edge/i });
	if (enter) expect(edge.tagName).toBe("SECTION");
	await act(async () => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	});
	await act(settle);
	await nextFrame();
	return edge;
}
