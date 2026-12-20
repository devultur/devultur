// @vitest-environment jsdom
import { Children, type ComponentProps, cloneElement, isValidElement, type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { cleanup, render, screen } from "@testing-library/react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { release } from "./crop-test-release";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperHandle, ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
type HandleProps = ComponentProps<typeof SdkHandle>;
function Theme({ children }: { children: ReactNode }) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(slot, props) => ({ ...props, "data-theme": slot })}>
			{children}
		</PartAttributesProvider>
	);
}
function Themed(props: HandleProps) {
	return (
		<Theme>
			<SdkHandle {...props} />
		</Theme>
	);
}
function LocalDefault({ render, onPointerUp, ...props }: HandleProps) {
	return (
		<Theme>
			<SdkHandle {...props} render={render ?? <section onPointerUp={onPointerUp} />} />
		</Theme>
	);
}
function DefaultSection({
	onBubble,
	render = <section onPointerUp={onBubble} />,
	...props
}: HandleProps & { onBubble: () => void }) {
	return (
		<Theme>
			<SdkHandle {...props} render={render} />
		</Theme>
	);
}
function Controls({ children, onRelease }: { children: ReactNode; onRelease: () => void }) {
	return Children.map(children, (child) =>
		isValidElement<HandleProps>(child) && child.type === ImageCropperHandle
			? cloneElement(child, { "aria-label": "Custom top edge", onPointerUp: onRelease })
			: child,
	);
}
const renderModes = ["default", "jsxDiv", "jsxSection", "keyedSection", "functionDiv", "functionSection"] as const;
type RenderMode = (typeof renderModes)[number];
function renderFor(mode: RenderMode): HandleProps["render"] {
	switch (mode) {
		case "default":
			return undefined;
		case "jsxDiv":
			return <div />;
		case "jsxSection":
			return <section />;
		case "keyedSection":
			return <section key="explicit" />;
		case "functionDiv":
			return (props) => <div {...props} />;
		case "functionSection":
			return (props) => <section {...props} />;
	}
}
const phases = ["pending", "capture", "preview"] as const;
const transitions = renderModes.flatMap((from) =>
	renderModes.filter((to) => from !== to).flatMap((to) => phases.map((phase) => ({ from, to, phase }))),
);
for (const owner of ["handle", "parent"] as const) {
	it.each(transitions)(`keeps the ${owner} release from $from to $to during $phase`, async ({ from, to, phase }) => {
		await checkRelease(
			phase,
			(changed, bubble) => (
				<Themed
					position="n"
					render={renderFor(changed ? to : from)}
					onPointerUp={owner === "handle" ? bubble : undefined}
				/>
			),
			owner,
		);
	});
}
it.each([
	"onKeyDown",
	"onKeyDownCapture",
	"onPointerDown",
	"onPointerDownCapture",
	"onClick",
	"onDoubleClick",
	"onFocus",
	"onMouseEnter",
	"onChange",
])("does not treat %s as the release callback", async (name) => {
	await checkRelease(
		"capture",
		(changed) => <Themed position="n" {...{ [name]: () => {} }} render={changed ? undefined : <section />} />,
		"parent",
	);
});
it.each(phases)("retains the previous key during $phase", async (phase) => {
	await checkRelease(phase, (changed, bubble) => (
		<Themed position="n" onPointerUp={bubble} render={<section key={changed ? "second" : "first"} />} />
	));
});
it.each(
	["default", "empty", "typed", "wrapper", "bareWrapper"].flatMap((mode) =>
		(["capture", "preview"] as const).map((phase) => ({ mode, phase })),
	),
)("uses $mode under a local theme during $phase", async ({ mode, phase }) => {
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			if (mode === "typed")
				return (
					<Controls onRelease={bubble}>
						<ImageCropperHandle position="n" />
					</Controls>
				);
			const explicit = mode === "default" || mode === "wrapper" ? <section onPointerUp={stale} /> : <section />;
			if (mode === "wrapper" || mode === "bareWrapper")
				return <DefaultSection position="n" onBubble={bubble} render={changed ? undefined : explicit} />;
			return <LocalDefault position="n" onPointerUp={bubble} render={changed ? undefined : explicit} />;
		},
		mode === "typed" ? "typed" : "handle",
	);
});

async function checkRelease(
	phase: (typeof phases)[number],
	control: (changed: boolean, bubble: () => void, stale: () => void) => ReactNode,
	owner: "typed" | "parent" | "handle" = "handle",
) {
	const preview = phase === "preview";
	const pending = phase === "pending";
	const controller = createImageCropperController();
	const events: string[] = [];
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const choose = (y: number) => setCrop({ ...crop, y, height: 540 - y });
		const changed = crop.y === (pending ? 39 : 44);
		function bubble() {
			events.push("bubble");
			choose(45);
		}
		return (
			<ImageCropper
				src="/photo.png"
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
	if (owner === "typed") expect(target.getAttribute("aria-label")).toBe("Custom top edge");
	else expect(target.getAttribute("data-theme")).toBe("handle");
	expect(events).toEqual(["step-key:41", "capture", "bubble", "drag:45"]);
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
	expect(screen.getByRole("slider")).toBe(target);
}
