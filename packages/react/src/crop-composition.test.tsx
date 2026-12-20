// @vitest-environment jsdom
import { type ComponentProps, type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
function Layout({ children, render }: { children: ReactNode; render: (content: ReactNode) => ReactNode }) {
	return render(children);
}
const edits = ["tag", "key", "viewport", "forwarded", "function", "layout", "default"];
it.each(
	edits.flatMap((edit) => [true, false].map((preview) => ({ edit, preview }))),
)("preserves release delivery on $edit (preview=$preview)", async ({ edit, preview }) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	const select = (y: number) => ({ x: 100, y, width: 800, height: 540 - y });
	function DefaultHandle({
		onBubble,
		render = <div onPointerUp={onBubble} />,
		...props
	}: HandleProps & { onBubble: () => void }) {
		return <SdkHandle {...props} render={render} />;
	}
	function Owner() {
		const [crop, setCrop] = useState(select(60));
		const handleBubble = () => {
			events.push("bubble");
			setCrop(select(45));
		};
		const changed = crop.y === 44;
		const Tag = changed && edit !== "key" ? "section" : "div";
		const handleStale = changed
			? undefined
			: () => {
					events.push("stale");
					setCrop(select(crop.y - 1));
				};
		const slot = <Tag key={edit === "key" ? String(changed) : "edge"} onPointerUp={handleStale} />;
		const Handle = edit === "forwarded" ? Forwarded : SdkHandle;
		const edge =
			edit === "default" ? (
				<DefaultHandle position="n" render={undefined} onBubble={handleBubble} />
			) : (
				<Handle
					position="n"
					render={
						edit === "function"
							? (props) => <Tag {...props} onPointerUp={handleStale} />
							: ["key", "tag", "forwarded"].includes(edit)
								? slot
								: undefined
					}
				/>
			);
		return (
			<ImageCropper
				src="/photo.png"
				crop={crop}
				controller={controller}
				onCropChange={setCrop}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
				onPointerUpCapture={() => {
					events.push("capture");
					flushSync(() => setCrop(select(44)));
				}}
				onPointerUp={edit === "layout" ? handleBubble : undefined}
			>
				<ImageCropperViewport render={edit === "viewport" ? slot : undefined}>
					<ImageCropperImage alt="Photo" />
					{edit === "layout" ? <Layout render={(children) => <Tag>{children}</Tag>}>{edge}</Layout> : edge}
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	await release(preview);
	const bubble = edit === "layout" || edit === "default";
	expect(events).toEqual(["step-key:41", "capture", ...(bubble ? ["bubble", "drag:45"] : ["drag:44"])]);
	expect(controller.getCrop()?.y).toBe(bubble ? 45 : 44);
});

it("keeps focus when a forwarded handle first receives a render prop", async () => {
	const controller = createImageCropperController();
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const custom = (props: ComponentProps<"div">) => <div {...props} />;
		return (
			<ImageCropper src="/photo.png" controller={controller} crop={crop} onCropChange={setCrop}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<Forwarded position="n" {...(crop.y === 59 ? { render: custom } : {})} />
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const control = screen.getByRole("slider", { name: "Top edge" });
	control.focus();
	for (const y of [59, 58]) {
		fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
		await act(settle);
		expect(controller.getCrop()?.y).toBe(y);
		expect(document.activeElement).toBe(control);
	}
});

const renderModes = ["element", "function", "default"];
const transitions = renderModes.flatMap((from) =>
	renderModes.flatMap((to) =>
		[true, false].flatMap((preview) => [true, false].map((swap) => ({ from, to, preview, swap }))),
	),
);
it.each(transitions)("refreshes a forwarded $from render switching to $to (preview=$preview, swap=$swap)", async ({
	from,
	to,
	preview,
	swap,
}) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const changed = crop.y === 44;
		const mode = changed ? to : from;
		const Tag = changed && swap ? "section" : "div";
		function handleRelease() {
			events.push(changed ? "new" : "old");
			const y = changed ? 45 : 38;
			setCrop({ ...crop, y, height: 540 - y });
		}
		const custom: HandleProps["render"] =
			mode === "default" ? undefined : mode === "element" ? (
				<Tag onPointerUp={handleRelease} />
			) : (
				(props) => <Tag {...props} onPointerUp={handleRelease} />
			);
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
				onPointerUpCapture={() => flushSync(() => setCrop({ ...crop, y: 44, height: 496 }))}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<Forwarded position="n" render={custom} />
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	await release(preview);
	expect(events).toEqual(to === "default" ? ["step-key:41", "drag:44"] : ["step-key:41", "new", "drag:45"]);
	expect(controller.getCrop()?.y).toBe(to === "default" ? 44 : 45);
});

function TopHandle(props: Omit<HandleProps, "position">) {
	return <SdkHandle {...props} position="n" />;
}

const fixedPositions = ["children", "element", "function"].flatMap((mode) =>
	["prop", "render", "retired"].flatMap((handler) => [false, true].map((preview) => ({ mode, handler, preview }))),
);
it.each(fixedPositions)("updates a fixed-position handle via $mode ($handler, preview=$preview)", async ({
	mode,
	handler,
	preview,
}) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const changed = crop.y === 44;
		const Tag = changed ? "section" : "div";
		function select(y: number) {
			setCrop({ ...crop, y, height: 540 - y });
		}
		function handleBubble() {
			events.push("bubble");
			select(45);
		}
		const controls = (
			<>
				<ImageCropperImage alt="Photo" />
				<TopHandle
					onPointerUp={handler === "prop" ? handleBubble : undefined}
					render={(props) => {
						if (handler === "prop") return <Tag {...props} />;
						if (handler === "retired" && changed) return <Tag {...props} />;
						return <Tag {...props} onPointerUp={changed ? handleBubble : () => events.push("stale")} />;
					}}
				/>
			</>
		);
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
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
			>
				{mode === "children" ? (
					<ImageCropperViewport>{controls}</ImageCropperViewport>
				) : (
					<ImageCropperViewport
						render={mode === "element" ? <div>{controls}</div> : (props) => <div {...props}>{controls}</div>}
					/>
				)}
			</ImageCropper>
		);
	}
	render(<Owner />);
	await release(preview);
	expect(events).toEqual(["step-key:41", "capture", ...(handler === "retired" ? ["drag:44"] : ["bubble", "drag:45"])]);
	expect(controller.getCrop()?.y).toBe(handler === "retired" ? 44 : 45);
});
