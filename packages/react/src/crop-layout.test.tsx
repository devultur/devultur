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

function Forwarded(props: ComponentProps<typeof SdkHandle>) {
	return <SdkHandle {...props} />;
}
function TopHandle(props: Omit<ComponentProps<typeof SdkHandle>, "position">) {
	return <SdkHandle {...props} position="n" />;
}
function Viewport(props: ComponentProps<typeof ImageCropperViewport>) {
	return <ImageCropperViewport {...props} />;
}
function Layout({ children, render }: { children: ReactNode; render: (child: ReactNode) => ReactNode }) {
	return render(children);
}
function Frame({ children }: { children: ReactNode }) {
	return <div>{children}</div>;
}
function Container({ children, render: Body }: { children: ReactNode; render: typeof Frame }) {
	return <Body>{children}</Body>;
}
const locations = ["layout", "viewport", "outer", "fixed", "forwarded", "internal", "forwarded swap", "internal swap"];
it.each(
	locations.flatMap((location) =>
		[true, false].flatMap((replace) => [true, false].map((preview) => ({ location, replace, preview }))),
	),
)("refreshes $location release (replace=$replace, preview=$preview)", async ({ location, replace, preview }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const changed = crop.y === 44;
		function select(y: number) {
			setCrop({ ...crop, y, height: 540 - y });
		}
		const update = changed
			? replace
				? () => {
						events.push("new");
						select(45);
					}
				: undefined
			: () => {
					events.push("old");
					select(crop.y - 1);
				};
		const Tag = changed && location.endsWith("swap") ? "section" : "div";
		const handle: ComponentProps<typeof SdkHandle>["render"] = (props) => <Tag {...props} onPointerUp={update} />;
		const edge = location.startsWith("internal") ? (
			<TopHandle render={handle} />
		) : location.startsWith("forwarded") ? (
			<Forwarded position="n" render={handle} />
		) : location === "fixed" ? (
			<TopHandle render={changed ? (props) => <div {...props} onPointerUp={update} /> : <div onPointerUp={update} />} />
		) : (
			<SdkHandle position="n" />
		);
		const viewport = (
			<Viewport render={location === "viewport" ? (props) => <div {...props} onPointerUp={update} /> : undefined}>
				<ImageCropperImage alt="Photo" />
				{location === "layout" ? (
					<Layout render={(child) => <div onPointerUp={update}>{child}</div>}>{edge}</Layout>
				) : (
					edge
				)}
			</Viewport>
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
				{location === "outer" ? (
					<Layout render={(child) => <div onPointerUp={update}>{child}</div>}>{viewport}</Layout>
				) : (
					viewport
				)}
			</ImageCropper>
		);
	}
	render(<Owner />);
	await release(preview);
	expect(events).toEqual(["step-key:41", "capture", ...(replace ? ["new", "drag:45"] : ["drag:44"])]);
	expect(controller.getCrop()?.y).toBe(replace ? 45 : 44);
});
it.each(
	["section", "key"].flatMap((host) =>
		[true, false].flatMap((jsx) => [true, false].map((preview) => ({ host, jsx, preview }))),
	),
)("drops $host render without losing the root (jsx=$jsx, preview=$preview)", async ({ host, jsx, preview }) => {
	const events: string[] = [];
	const controller = createImageCropperController();
	function Owner() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const Tag = host === "section" ? "section" : "div";
		const key = host === "key" ? "edge" : undefined;
		const handleStale = () => events.push("stale");
		function select(y: number) {
			setCrop({ ...crop, y, height: 540 - y });
		}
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
				onPointerUp={() => {
					events.push("root");
					select(45);
				}}
				onCropCommit={(value, details) => events.push(`${details.reason}:${value.y}`)}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<Forwarded
						position="n"
						render={
							crop.y === 44 ? undefined : jsx ? (
								<Tag key={key} onPointerUp={handleStale} />
							) : (
								(props) => <Tag {...props} key={key} onPointerUp={handleStale} />
							)
						}
					/>
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Owner />);
	await release(preview);
	expect(events).toEqual(["step-key:41", "capture", "root", "drag:45"]);
	expect(controller.getCrop()?.y).toBe(45);
});
it("keeps the same component passed to a layout across keyboard steps", async () => {
	const controller = createImageCropperController();
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		return (
			<ImageCropper src="/photo.png" controller={controller} crop={crop} onCropChange={setCrop}>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					<Container render={Frame}>
						<SdkHandle position="n" />
					</Container>
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Editor />);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const edge = screen.getByRole("slider", { name: "Top edge" });
	edge.focus();
	for (const y of [59, 58]) {
		fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
		await act(settle);
		expect(controller.getCrop()?.y).toBe(y);
		expect(document.activeElement).toBe(edge);
	}
});

it.each(["plain", "frame"])("keeps a removed child under %s until bubble", async (mode) => {
	const controller = createImageCropperController();
	const events: string[] = [];
	function Editor() {
		const [crop, setCrop] = useState({ x: 100, y: 60, width: 800, height: 480 });
		const edge = crop.y !== 44 && <SdkHandle position="n" />;
		return (
			<ImageCropper
				src="/photo.png"
				controller={controller}
				crop={crop}
				onCropChange={setCrop}
				onPointerUpCapture={() => flushSync(() => setCrop({ ...crop, y: 44, height: 496 }))}
				onPointerUp={() => events.push("up")}
			>
				<ImageCropperViewport>
					<ImageCropperImage alt="Photo" />
					{mode === "plain" ? <Frame>{edge}</Frame> : <Container render={Frame}>{edge}</Container>}
				</ImageCropperViewport>
			</ImageCropper>
		);
	}
	render(<Editor />);
	await release(true);
	expect(events).toEqual(["up"]);
	expect(screen.queryByRole("slider", { name: "Top edge" })).toBeNull();
});
