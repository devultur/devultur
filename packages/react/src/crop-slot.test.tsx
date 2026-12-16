// @vitest-environment jsdom
import { type ComponentProps, cloneElement, type ReactElement, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperConfirm, ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

vi.mock("@ui-sdk/core/image", () => ({ cropImage: vi.fn() }));
beforeEach(() => {
	vi.mocked(cropImage).mockClear();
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
const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
async function release(preview: boolean) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const edge = screen.getByRole("slider", { name: "Top edge" });
	fireEvent.pointerDown(edge, pointer);
	fireEvent.pointerMove(edge, { ...pointer, clientY: 82 });
	await nextFrame();
	fireEvent.keyDown(edge, { key: "ArrowUp" });
	await act(settle);
	fireEvent.pointerMove(edge, { ...pointer, clientY: 79 });
	if (preview) await nextFrame();
	act(() => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	});
	await act(settle);
	await nextFrame();
}

type HandleProps = ComponentProps<typeof SdkHandle>;
function Forwarded(props: HandleProps) {
	return <SdkHandle {...props} />;
}
function Slot({ children, ...props }: { children: ReactElement } & Record<string, unknown>) {
	return cloneElement(children, props);
}
it("forwards disabled to a slotted confirm", async () => {
	const onCrop = vi.fn();
	render(
		<ImageCropper src="/photo.png" onCrop={onCrop}>
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
			</ImageCropperViewport>
			<Slot disabled>
				<ImageCropperConfirm>Confirm</ImageCropperConfirm>
			</Slot>
		</ImageCropper>,
	);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const button = screen.getByRole("button") as HTMLButtonElement;

	fireEvent.click(button);
	await act(settle);
	expect(button.disabled).toBe(true);
	expect(cropImage).not.toHaveBeenCalled();
	expect(onCrop).not.toHaveBeenCalled();
});
function DefaultHandle({
	onBubble,
	render = <section onPointerUp={onBubble} />,
	...props
}: HandleProps & { onBubble: React.PointerEventHandler<HTMLElement> }) {
	return <SdkHandle {...props} render={render} />;
}
it.each(
	["slot", "jsx", "function"].flatMap((mode) => [false, true].map((preview) => ({ mode, preview }))),
)("preserves $mode handler under a wrapper (preview=$preview)", async ({ mode, preview }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	const control = { current: null as HTMLDivElement | null };
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const select = (y: number) => setCrop({ ...crop, y, height: 540 - y });
		function handleBubble(event: React.PointerEvent<HTMLElement>) {
			expect(event.currentTarget.getAttribute("data-slot")).toBe("image-cropper-handle");
			events.push("bubble");
			select(45);
		}
		const stale = () => events.push("stale");
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUpCapture={() => {
					events.push("capture");
					flushSync(() => select(44));
				}}
				onPointerUp={() => events.push("root")}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					{mode === "slot" ? (
						<Slot onPointerUp={handleBubble} className="from-slot" ref={control}>
							<Forwarded position="n" />
						</Slot>
					) : (
						<DefaultHandle
							onBubble={handleBubble}
							position="n"
							render={
								crop.y === 44 ? undefined : mode === "jsx" ? (
									<section onPointerUp={stale} />
								) : (
									(props) => <section {...props} onPointerUp={stale} />
								)
							}
						/>
					)}
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	await release(preview);
	expect(events).toEqual(["step-key:41", "capture", "bubble", "root", "drag:45"]);
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
	if (mode === "slot") expect(control.current).toBe(screen.getByRole("slider", { name: "Top edge" }));
	if (mode === "slot")
		expect(screen.getByRole("slider", { name: "Top edge" }).classList.contains("from-slot")).toBe(true);
});
