// @vitest-environment jsdom
import { type ComponentProps, cloneElement, forwardRef, memo, type ReactElement, type ReactNode } from "react";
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
function Icon() {
	return <i />;
}
function Attach({ children, adjust }: { children: ReactElement<{ onPointerUp?: () => void }>; adjust: () => void }) {
	return cloneElement(children, { onPointerUp: adjust });
}
const layouts = [
	"group-insert",
	"group-remove",
	"group-change",
	"group-switch",
	"group-nested",
	"group-add-sibling",
	"icon",
	"group",
	"attach",
	"detach",
	"plain",
	"keyed",
	"inside",
	"outside",
	"both",
	"shell",
	"multiple",
	"multiple-deep",
] as const;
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
			const handler =
				(layout === "attach") === changed && (layout === "attach" || layout === "detach")
					? undefined
					: changed
						? edit === "remove"
							? undefined
							: bubble
						: edit === "add"
							? undefined
							: stale;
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
			if (layout.startsWith("group-")) {
				const group = (
					<>
						{element}
						<Bottom position="s" onPointerUp={decoration} />
					</>
				);
				if (layout === "group-change") return <Theme>{changed ? <div>{group}</div> : <aside>{group}</aside>}</Theme>;
				if (layout === "group-switch")
					return <Theme>{changed ? <Shell>{group}</Shell> : <aside>{group}</aside>}</Theme>;
				if (layout === "group-nested")
					return (
						<Theme>
							<div>{changed ? <aside>{group}</aside> : group}</div>
						</Theme>
					);
				if (layout === "group-add-sibling")
					return (
						<Theme>
							{changed ? (
								<div>
									{group}
									<Icon />
								</div>
							) : (
								group
							)}
						</Theme>
					);
				return <Theme>{changed === (layout === "group-insert") ? <aside>{group}</aside> : group}</Theme>;
			}
			if (layout === "attach" || layout === "detach") {
				const attach = (layout === "attach") === changed;
				return <Theme>{attach ? <Attach adjust={changed ? bubble : stale}>{element}</Attach> : element}</Theme>;
			}
			const inner =
				layout === "shell" && changed ? (
					<Shell>{element}</Shell>
				) : (layout === "inside" || layout === "multiple-deep") && changed ? (
					<aside>{element}</aside>
				) : (
					element
				);
			const keyed = layout === "keyed";
			const group = (
				<div key={keyed ? "control" : undefined}>
					{inner}
					{layout === "icon" ? <Icon /> : layout === "group" ? <SdkHandle position="s" /> : null}
				</div>
			);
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
			const reordered = changed && ["plain", "icon", "group", "both", "keyed"].includes(layout);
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
		edit === "remove" && layout !== "attach" ? "parent" : "handle",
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

it.each(
	[
		"static",
		"static-icon",
		"clone-selection",
		"retire-selection",
		"split",
		"join",
		"clone-icon",
		"clone-handle",
		"retire-icon",
		"retire-handle",
	].flatMap((layout) => [true, false].flatMap((keyed) => phases.map((phase) => ({ layout, keyed, phase })))),
)("splits $layout at $phase (keyed=$keyed)", async ({ layout, keyed, phase }) => {
	await checkRelease(phase, (changed, bubble, stale) => {
		const Top = phase === "pending" ? SdkHandle : ImageCropperHandle;
		const north = <Top key={keyed ? "n" : undefined} position="n" onPointerUp={changed ? bubble : stale} />;
		const south = <SdkHandle key={keyed ? "s" : undefined} position="s" onPointerUp={stale} />;
		const west = <SdkHandle key={keyed ? "w" : undefined} position="w" onPointerUp={stale} />;
		if (layout.startsWith("static"))
			return (
				<Theme>
					{north}
					<div>
						{south}
						{layout === "static" ? west : <Icon />}
					</div>
				</Theme>
			);
		if (layout.startsWith("clone") || layout.startsWith("retire")) {
			const wrapped =
				changed === layout.startsWith("clone") ? (
					<Attach adjust={changed ? bubble : stale}>
						<Top position="n" />
					</Attach>
				) : (
					north
				);
			return (
				<Theme>
					{wrapped}
					{layout.endsWith("-icon") ? (
						<Icon />
					) : layout.endsWith("-selection") ? (
						<ImageCropperSelection onPointerUp={stale} />
					) : (
						south
					)}
				</Theme>
			);
		}
		const separate = (layout === "split") === changed;
		return (
			<Theme>
				{separate ? (
					<>
						<aside>
							{south}
							{west}
						</aside>
						{north}
					</>
				) : (
					<>
						{north}
						{south}
						{west}
					</>
				)}
			</Theme>
		);
	});
});
