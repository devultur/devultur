// @vitest-environment jsdom
import { type ComponentProps, forwardRef, memo, type ReactNode } from "react";
import { cleanup } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, it, vi } from "vitest";
import { checkRelease, phases, Theme, Themed } from "./crop-test-owners";
import { ImageCropperSelection, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
type HandleProps = ComponentProps<typeof SdkHandle>;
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
