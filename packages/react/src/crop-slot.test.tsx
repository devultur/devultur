// @vitest-environment jsdom
import { type ComponentProps, cloneElement, type ReactElement, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cropImage } from "@ui-sdk/core/image";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { release } from "./crop-test-release";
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
function Div(props: ComponentProps<"div">) {
	return <div {...props} />;
}
function Section(props: ComponentProps<"section">) {
	return <section {...props} />;
}
it.each(
	[true, false].flatMap((custom) => [true, false].map((preview) => ({ custom, preview }))),
)("retains a locally replaced handle (preview=$preview custom=$custom)", async ({ preview, custom }) => {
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
							const Tag = props["data-entered"] === "yes" ? (custom ? Section : "section") : custom ? Div : "div";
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

function DefaultViewport({ render = <section />, ...props }: ComponentProps<typeof ImageCropperViewport>) {
	return <ImageCropperViewport {...props} render={render} />;
}
it.each(
	["viewport", "handle", "themed"].flatMap((slot) =>
		[false, true].flatMap((add) => [false, true].map((preview) => ({ slot, add, preview }))),
	),
)("keeps the correct $slot section (add=$add, preview=$preview)", async ({ slot, add, preview }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const explicit = (crop.y === 44) === add;
		function select(y: number) {
			setCrop({ ...crop, y, height: 540 - y });
		}
		function handleBubble() {
			events.push("bubble");
			select(45);
		}
		const view = slot !== "handle";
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
				onCropCommit={(next, details) => events.push(`${details.reason}:${next.y}`)}
			>
				<DefaultViewport render={view && explicit ? <section /> : undefined}>
					<ImageCropperImage alt="Photo" />
					{slot === "themed" ? (
						<PartAttributesProvider
							primitive={imageCropper}
							attributes={(name, props) => ({ ...props, "data-theme": name })}
						>
							<SdkHandle
								position="n"
								onPointerUp={handleBubble}
								render={(props) => (crop.y === 44 || crop.y === 45 ? <section {...props} /> : <div {...props} />)}
							/>
						</PartAttributesProvider>
					) : view ? (
						<SdkHandle position="n" onPointerUp={handleBubble} />
					) : (
						<DefaultHandle
							position="n"
							onBubble={handleBubble}
							render={explicit ? <section onPointerUp={handleBubble} /> : undefined}
						/>
					)}
				</DefaultViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	const target = await release(preview);
	expect(events).toEqual(["step-key:41", "capture", "bubble", "drag:45"]);
	expect(target.isConnected).toBe(slot !== "themed");
	if (slot === "themed") expect(screen.getByRole("slider").getAttribute("data-theme")).toBe("handle");
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
});
