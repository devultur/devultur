// @vitest-environment jsdom
import { type ComponentProps, forwardRef, memo, type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { cleanup, render, screen } from "@testing-library/react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { release } from "./crop-test-release";
import { createImageCropperController, ImageCropper } from "./index";
import { ImageCropperImage, ImageCropperSelection, ImageCropperViewport } from "./parts/image-cropper";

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
function Monitor({ onTrack, ...props }: HandleProps & { onTrack: () => void }) {
	return (
		<Theme>
			<SdkHandle {...props} onFocus={onTrack} />
		</Theme>
	);
}
function Adjusted({
	adjust,
	render = <section onPointerUp={adjust} />,
	...props
}: HandleProps & { adjust: () => void }) {
	return (
		<Theme>
			<SdkHandle {...props} render={render} />
		</Theme>
	);
}
function Slot({ children }: { children: ReactNode }) {
	return children;
}
const MemoThemed = memo(Themed);
const RefThemed = forwardRef<HTMLDivElement, HandleProps>((props, ref) => (
	<Theme>
		<SdkHandle {...props} ref={ref} />
	</Theme>
));
const phases = ["pending", "capture", "preview"] as const;
const stages = phases.flatMap((phase) => ["handle", "selection", "viewport"].map((part) => ({ phase, part })));
const layouts = stages.flatMap((stage) =>
	["direct", "nested", "tracked", "add", "retire"].map((mode) => ({ ...stage, mode })),
);
it.each(layouts)("preserves $part in $mode at $phase", async ({ phase, part, mode }) => {
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const add = mode === "add";
			const template = add ? (
				changed ? (
					<div onPointerUp={bubble} />
				) : undefined
			) : changed ? undefined : (
				<section onPointerUp={mode === "retire" ? stale : undefined} />
			);
			const inner = <SdkHandle position="n" />;
			const target =
				part === "viewport" ? (
					<ImageCropperViewport render={template}>{inner}</ImageCropperViewport>
				) : part === "selection" ? (
					<ImageCropperSelection render={template}>{inner}</ImageCropperSelection>
				) : (
					<SdkHandle position="n" render={template} />
				);
			if (mode === "direct") return <Theme>{target}</Theme>;
			if (mode === "nested")
				return (
					<Slot>
						<Theme>{target}</Theme>
					</Slot>
				);
			if (part === "handle")
				return mode === "tracked" ? (
					<Monitor onTrack={() => {}} position="n" render={template} />
				) : (
					<Themed position="n" render={template} />
				);
			const Part = part === "selection" ? ImageCropperSelection : ImageCropperViewport;
			return (
				<LocalPanel Control={Part} onTrack={mode === "tracked" ? () => {} : undefined} render={template}>
					{inner}
				</LocalPanel>
			);
		},
		mode === "add" ? "handle" : "parent",
	);
});
function LocalPanel({
	Control,
	render,
	children,
}: {
	Control: typeof ImageCropperViewport | typeof ImageCropperSelection;
	render: React.ReactElement | undefined;
	children: ReactNode;
	onTrack?: (() => void) | undefined;
}) {
	return (
		<Theme>
			<Control render={render}>{children}</Control>
		</Theme>
	);
}
const callbacks = [
	"memo",
	"ref",
	"add-div",
	"add-section",
	"add-function",
	"drop-function",
	"drop-listener",
	"adjust",
	"onTrack",
	"nested-slot",
] as const;
it.each(callbacks.flatMap((mode) => phases.map((phase) => ({ mode, phase }))))("delivers $mode at $phase", async ({
	mode,
	phase,
}) => {
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const clear = changed ? undefined : <section />;
			switch (mode) {
				case "memo":
					return <MemoThemed position="n" render={changed ? <section onPointerUp={bubble} /> : undefined} />;
				case "ref":
					return <RefThemed position="n" render={changed ? <section onPointerUp={bubble} /> : undefined} />;
				case "onTrack":
					return <Monitor position="n" onTrack={() => {}} render={clear} />;
				case "nested-slot":
					return (
						<Slot>
							<Themed position="n" render={clear} />
						</Slot>
					);
				case "adjust":
					return <Adjusted position="n" adjust={bubble} render={clear} />;
				case "add-div":
					return <Themed position="n" render={changed ? <div onPointerUp={bubble} /> : undefined} />;
				case "add-section":
					return <Themed position="n" render={changed ? <section onPointerUp={bubble} /> : undefined} />;
				case "add-function":
					return (
						<Themed
							position="n"
							render={changed ? (props) => <section {...props} onPointerUp={bubble} /> : undefined}
						/>
					);
				case "drop-function":
					return (
						<DefaultSection
							position="n"
							onBubble={bubble}
							render={changed ? undefined : (props) => <section {...props} />}
						/>
					);
				case "drop-listener":
					return (
						<DefaultSection
							position="n"
							onBubble={bubble}
							render={changed ? undefined : (props) => <section {...props} onPointerUp={stale} />}
						/>
					);
			}
		},
		mode === "onTrack" || mode === "nested-slot" ? "parent" : "handle",
	);
});
async function checkRelease(
	phase: (typeof phases)[number],
	control: (changed: boolean, bubble: () => void, stale: () => void) => ReactNode,
	owner: "parent" | "handle" = "handle",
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
	expect(target.getAttribute("data-theme")).toBe("handle");
	expect(events).toEqual(["step-key:41", "capture", "bubble", "drag:45"]);
	expect(controller.getCrop()).toMatchObject({ y: 45, height: 495 });
	expect(screen.getByRole("slider", { name: "Top edge" })).toBe(target);
}

function Div(props: ComponentProps<"div">) {
	return <div {...props} />;
}
function Section(props: ComponentProps<"section">) {
	return <section {...props} />;
}
const hosts = ["native", "component"] as const;
const changes = hosts.flatMap((from) =>
	hosts.flatMap((to) => phases.flatMap((phase) => [true, false].map((remove) => ({ from, to, phase, remove })))),
);
it.each(changes)("changes from $from to $to during $phase (remove=$remove)", async ({ phase, from, to, remove }) => {
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const First = from === "native" ? "div" : Div;
			const Last = to === "native" ? "section" : Section;
			const finalProps = remove ? {} : { onPointerUp: bubble };
			return <Themed position="n" render={changed ? <Last {...finalProps} /> : <First onPointerUp={stale} />} />;
		},
		remove ? "parent" : "handle",
	);
});
