// @vitest-environment jsdom
import { type ComponentProps, createRef, useState } from "react";
import { flushSync } from "react-dom";
import { cleanup, render, screen } from "@testing-library/react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as Handle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { release } from "./crop-test-release";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
type HandleProps = ComponentProps<typeof Handle>;
function ThemedHandle(props: HandleProps) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(slot, props) => ({ ...props, "data-theme": slot })}>
			<Handle {...props} />
		</PartAttributesProvider>
	);
}
function Pair({
	render,
	top,
	bottom,
}: {
	render: HandleProps["render"];
	top: HandleProps["ref"];
	bottom: HandleProps["ref"];
}) {
	return (
		<>
			<Handle position="n" render={render} ref={top} />
			<Handle position="s" render={render} ref={bottom} />
		</>
	);
}
it.each(
	["same", "different", "inner"].flatMap((mode) => [true, false].map((preview) => ({ mode, preview }))),
)("preserves the $mode release target (preview=$preview)", async ({ mode, preview }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	const top = createRef<HTMLDivElement>();
	const bottom = createRef<HTMLDivElement>();
	const nodes: HTMLElement[] = [];
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		function choose(y: number) {
			setCrop({ ...crop, y, height: 540 - y });
		}
		function bubble(event: React.PointerEvent<HTMLElement>) {
			const node = event.currentTarget;
			events.push(node.getAttribute("aria-label") ?? "lost");
			nodes.push(node);
			if (mode === "inner") expect(node.getAttribute("data-theme")).toBe("handle");
			else {
				expect(top.current).toBe(node);
				expect(bottom.current?.getAttribute("aria-label")).toBe("Bottom edge");
			}
			choose(45);
		}
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUpCapture={(event) => {
					events.push("capture");
					nodes.push(event.target as HTMLElement);
					flushSync(() => choose(44));
				}}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					{mode === "inner" ? (
						<ThemedHandle
							position="n"
							ref={top}
							render={crop.y === 44 ? undefined : <section />}
							onPointerUp={bubble}
						/>
					) : (
						<Pair
							top={top}
							bottom={bottom}
							render={(props) => {
								const Tag = mode === "different" && props["aria-label"] === "Bottom edge" ? "section" : "div";
								return <Tag {...props} onPointerUp={bubble} />;
							}}
						/>
					)}
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Editor />);
	const edge = await release(preview);
	expect(events).toEqual(["step-key:41", "capture", "Top edge", "drag:45"]);
	expect(nodes[0]).toBe(edge);
	expect(nodes[1]).toBe(edge);
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
	expect(top.current).toBe(screen.getByRole("slider", { name: "Top edge" }));
});
