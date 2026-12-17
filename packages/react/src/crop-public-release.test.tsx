// @vitest-environment jsdom
import { type ComponentProps, forwardRef, memo, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkRelease, phases, Theme } from "./crop-test-owners";
import { ImageCropper, ImageCropperHandle, ImageCropperSelection, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const Memo = memo(ImageCropperHandle);
const Forward = forwardRef<HTMLDivElement, ComponentProps<typeof SdkHandle>>((props, ref) => (
	<SdkHandle {...props} ref={ref} />
));
function Fixed(props: ComponentProps<typeof SdkHandle>) {
	return <ImageCropperHandle {...props} position="n" />;
}
const layouts = ["plain", "keyed", "inside", "outside", "both", "shell", "multiple", "multiple-deep"] as const;
const controls = ["handle", "selection", "viewport", "wrapper"] as const;
function Shell({ children }: { children: ReactNode }) {
	return <section>{children}</section>;
}
it.each(
	layouts.flatMap((layout) =>
		controls
			.filter((control) => !layout.startsWith("multiple") || control === "handle" || control === "wrapper")
			.flatMap((control) =>
				phases.flatMap((phase) => ["add", "replace", "remove"].map((edit) => ({ layout, control, phase, edit }))),
			),
	),
)("tracks $edit on a public $control under $layout at $phase", async ({ layout, control, phase, edit }) => {
	const decoration = vi.fn();
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const handler = changed ? (edit === "remove" ? undefined : bubble) : edit === "add" ? undefined : stale;
			const Direct = phase === "capture" ? ImageCropperHandle : SdkHandle;
			const Edge =
				control === "wrapper" ? (phase === "capture" ? Memo : phase === "pending" ? Forward : Fixed) : Direct;
			const Bottom = Edge === Fixed ? SdkHandle : Edge;
			const Part = control === "selection" ? ImageCropperSelection : ImageCropperViewport;
			const element =
				control === "handle" || control === "wrapper" ? (
					<Edge position="n" onPointerUp={handler} />
				) : (
					<Part onPointerUp={handler}>
						<Edge position="n" />
					</Part>
				);
			const inner =
				layout === "shell" && changed ? (
					<Shell>{element}</Shell>
				) : (layout === "inside" || layout === "multiple-deep") && changed ? (
					<aside>{element}</aside>
				) : (
					element
				);
			const keyed = layout === "keyed";
			const group = <div key={keyed ? "control" : undefined}>{inner}</div>;
			const outer = changed && (layout === "outside" || layout === "both") ? <section>{group}</section> : group;
			const other = <div key={keyed ? "decoration" : undefined} onPointerUp={decoration} />;
			if (layout.startsWith("multiple")) {
				const bottom = (
					<div onPointerUp={decoration}>
						<Bottom position="s" onPointerUp={decoration} />
					</div>
				);
				return (
					<Theme>
						{changed ? (
							<>
								{bottom}
								{other}
								{outer}
							</>
						) : (
							<>
								{outer}
								{bottom}
								{other}
							</>
						)}
					</Theme>
				);
			}
			const reordered = changed && ["plain", "both", "keyed"].includes(layout);
			return (
				<Theme>
					{reordered ? (
						<>
							{other}
							{outer}
						</>
					) : (
						<>
							{outer}
							{other}
						</>
					)}
				</Theme>
			);
		},
		edit === "remove" ? "parent" : "handle",
	);
	expect(decoration).not.toHaveBeenCalled();
});

it.each(
	["jsx", "function"].flatMap((kind) =>
		["neither", "capture", "bubble", "both"].map((explicit) => ({ kind, explicit })),
	),
)("preserves $kind defaults with $explicit handlers", ({ kind, explicit }) => {
	const capture = explicit === "capture" || explicit === "both";
	const bubble = explicit === "bubble" || explicit === "both";
	const events: string[] = [];
	const defaults = { onPointerUpCapture: () => events.push("capture"), onPointerUp: () => events.push("bubble") };
	function Default({
		onPointerUpCapture = defaults.onPointerUpCapture,
		onPointerUp = defaults.onPointerUp,
		...props
	}: ComponentProps<"div">) {
		return <div {...props} onPointerUpCapture={onPointerUpCapture} onPointerUp={onPointerUp} />;
	}
	render(
		<ImageCropper
			src="/x"
			onPointerUp={bubble ? () => events.push("explicit up") : undefined}
			onPointerUpCapture={capture ? () => events.push("explicit capture") : undefined}
			render={kind === "jsx" ? <Default /> : (props) => <div {...defaults} {...props} />}
		>
			<button type="button">Tap</button>
		</ImageCropper>,
	);
	const button = screen.getByRole("button", { name: "Tap" });
	fireEvent.pointerDown(button, { pointerId: 1, button: 0 });
	fireEvent.pointerUp(button, { pointerId: 1, button: 0 });
	expect(events).toEqual([capture ? "explicit capture" : "capture", bubble ? "explicit up" : "bubble"]);
});
