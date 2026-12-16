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
async function release(preview: boolean, enter = false) {
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const initial = screen.getByRole("slider");
	fireEvent.pointerDown(initial, pointer);
	fireEvent.pointerMove(initial, { ...pointer, clientY: 82 });
	await nextFrame();
	fireEvent.keyDown(initial, { key: "ArrowUp" });
	await act(settle);
	fireEvent.pointerMove(initial, { ...pointer, clientY: 79 });
	if (preview) await nextFrame();
	if (enter) {
		expect(initial.tagName).toBe("DIV");
		fireEvent.pointerEnter(initial, { ...pointer, clientY: 79 });
	}
	const edge = screen.getByRole("slider");
	if (enter) expect(edge.tagName).toBe("SECTION");
	act(() => {
		fireEvent.pointerUp(edge, { ...pointer, clientY: 79, buttons: 0 });
	});
	await act(settle);
	await nextFrame();
	return edge;
}

type HandleProps = ComponentProps<typeof SdkHandle>;
function Forwarded(props: HandleProps) {
	return <SdkHandle {...props} />;
}
function TopHandle(props: Omit<HandleProps, "position">) {
	return <SdkHandle {...props} position="n" />;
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
	["slot", "fixed", "jsx", "function"].flatMap((mode) => [false, true].map((preview) => ({ mode, preview }))),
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
					{mode === "fixed" ? (
						<Slot aria-label="Custom top edge" onPointerUp={handleBubble}>
							<TopHandle />
						</Slot>
					) : mode === "slot" ? (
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
	if (mode === "fixed") expect(screen.getByRole("slider", { name: "Custom top edge" })).toBeDefined();
	if (mode === "slot") expect(control.current).toBe(screen.getByRole("slider", { name: "Top edge" }));
	if (mode === "slot")
		expect(screen.getByRole("slider", { name: "Top edge" }).classList.contains("from-slot")).toBe(true);
});

function HoverHandle({ render }: Pick<HandleProps, "render">) {
	const [entered, setEntered] = useState(false);
	return (
		<SdkHandle
			position="n"
			data-entered={entered ? "yes" : "no"}
			onPointerEnter={() => setEntered(true)}
			render={render}
		/>
	);
}
it.each([true, false])("retains a locally replaced handle on release (preview=%s)", async (preview) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		function select(y: number) {
			setCrop({ ...crop, y, height: 540 - y });
		}
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUpCapture={(e) => {
					events.push(`capture:${(e.target as Element).isConnected}`);
					flushSync(() => select(44));
				}}
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<HoverHandle
						render={(props) => {
							const Tag = props["data-entered"] === "yes" ? "section" : "div";
							return (
								<Tag
									{...props}
									onPointerUp={(event) => {
										events.push(`bubble:${event.currentTarget.isConnected}`);
										select(45);
									}}
								/>
							);
						}}
					/>
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	const edge = await release(preview, true);
	expect(events).toEqual(["step-key:41", "capture:true", "bubble:true", "drag:45"]);
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
	expect(edge.isConnected).toBe(true);
});

function CloneLayout({ render }: { render: () => ReactElement<{ className?: string }> }) {
	return cloneElement(render(), { className: "from-layout" });
}
it("keeps a custom layout's returned element available to clone", async () => {
	render(
		<ImageCropper src="/photo.png">
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
				<CloneLayout render={() => <div data-testid="panel" />} />
			</ImageCropperViewport>
		</ImageCropper>,
	);
	expect(screen.getByTestId("panel").className).toBe("from-layout");
});
