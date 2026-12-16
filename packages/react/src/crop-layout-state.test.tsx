// @vitest-environment jsdom
import { createRef, forwardRef, memo, StrictMode, useId, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ImageCropper } from "./parts/image-cropper";

it("keeps state, comparator and ref in a nested layout through parent updates", () => {
	const root = createRef<HTMLButtonElement>();
	const compare = vi.fn((left: { label: string }, right: { label: string }) => left.label === right.label);
	const Control = memo(
		forwardRef<HTMLButtonElement, { label: string; version: number }>(({ label }, ref) => {
			const [count, setCount] = useState(0);
			const id = useId();
			return (
				<button type="button" id={id} ref={ref} onClick={() => setCount((c) => c + 1)}>
					{label} {count}
				</button>
			);
		}),
		compare,
	);
	function editor(label: string, version: number) {
		return (
			<StrictMode>
				<ImageCropper src="/photo.png">
					<Control ref={root} label={label} version={version} />
				</ImageCropper>
			</StrictMode>
		);
	}
	const app = render(editor("First", 0));
	const button = screen.getByRole("button", { name: "First 0" });
	const id = button.id;
	expect(root.current).toBe(button);
	fireEvent.click(button);
	compare.mockClear();
	app.rerender(editor("First", 1));
	expect(compare).toHaveReturnedWith(true);
	expect(screen.getByRole("button", { name: "First 1" })).toBe(button);
	app.rerender(editor("Second", 2));
	expect(compare).toHaveReturnedWith(false);
	expect(screen.getByRole("button", { name: "Second 1" })).toBe(button);
	expect(root.current?.id).toBe(id);
	app.unmount();
	expect(root.current).toBeNull();
});
