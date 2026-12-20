import { type ComponentProps, type ReactElement, type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { render, screen } from "@testing-library/react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { expect } from "vitest";
import { release } from "./crop-test-release";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

type HandleProps = ComponentProps<typeof SdkHandle>;
export function Theme({ children }: { children: ReactNode }) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(slot, props) => ({ ...props, "data-theme": slot })}>
			{children}
		</PartAttributesProvider>
	);
}
export function Themed(props: HandleProps) {
	return (
		<Theme>
			<SdkHandle {...props} />
		</Theme>
	);
}

export const transitions = [
	"icon-tag",
	"icon-key",
	"add-icon",
	"remove-icon",
	"remove-equal",
	"add-equal",
	"reorder-keyed",
	"reorder-plain",
	"overlay-tag",
	"overlay-sibling-key",
	"remove-custom",
	"add-custom",
	"nested-custom-key",
	"component-sibling-tag",
	"fragment-tag",
	"provider-tag",
	"html-tag",
	"fragment-key",
	"provider-key",
	"nested-key",
	"adjacent-tag",
	"adjacent-key",
	"decorated-key",
	"add-adjacent",
	"remove-adjacent",
	"add-fragment",
	"remove-fragment",
	"add-provider",
	"remove-provider",
	"add-html",
	"remove-html",
] as const;

export const phases = ["pending", "capture", "preview"] as const;

export async function checkRelease(
	phase: (typeof phases)[number],
	control: (changed: boolean, bubble: () => void, stale: () => void) => ReactNode,
	owner: "parent" | "handle" = "handle",
	persist = false,
	root?: (changed: boolean, bubble: () => void, stale: () => void) => ReactElement,
) {
	const preview = phase === "preview";
	const pending = phase === "pending";
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const choose = (y: number) => setCrop({ ...crop, y, height: 540 - y });
		const changed = crop.y === (pending ? 39 : 44) || (persist && crop.y === 45);
		function bubble() {
			events.push("bubble");
			choose(45);
		}
		return (
			<ImageCropper
				src="/photo.png"
				render={root?.(changed, bubble, () => events.push("old"))}
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUp={owner === "parent" ? bubble : undefined}
				onPointerUpCapture={() => {
					events.push("capture");
					if (!pending) flushSync(() => choose(44));
				}}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					{control(changed, bubble, () => events.push("old"))}
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	const target = await release(preview);
	expect(target.getAttribute("data-theme")).toBe("handle");
	expect(events).toEqual(["step-key:41", "capture", "bubble", "drag:45"]);
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
	if (!persist) expect(screen.getByRole("slider", { name: "Top edge" })).toBe(target);
}
