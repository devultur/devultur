import { cloneElement, type PointerEventHandler, type ReactElement, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ImageCropperConfirm } from "@devultur/react/image-cropper";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle, ImageCropperImage, ImageCropperViewport } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import type { OwnerFixture } from "../fixtures";
export function TopHandle(props: Omit<React.ComponentProps<typeof ImageCropperHandle>, "position">) {
	return <ImageCropperHandle {...props} position="n" />;
}
export function ForwardedHandle(props: React.ComponentProps<typeof ImageCropperHandle>) {
	return <ImageCropperHandle {...props} />;
}
export function Layout({
	children,
	render,
}: {
	children: React.ReactNode;
	render: (children: React.ReactNode) => React.ReactNode;
}) {
	return render(children);
}
export function DefaultHandle({
	onBubble,
	render = <div onPointerUp={onBubble} />,
	...props
}: React.ComponentProps<typeof ImageCropperHandle> & { onBubble: PointerEventHandler<HTMLElement> }) {
	return <ImageCropperHandle {...props} render={render} />;
}

function Frame({ children }: { children: React.ReactNode }) {
	return <div>{children}</div>;
}
function Container({ children, render: Body }: { children: React.ReactNode; render: typeof Frame }) {
	return <Body>{children}</Body>;
}
function Viewport(props: React.ComponentProps<typeof ImageCropperViewport>) {
	return <ImageCropperViewport {...props} />;
}

function Slot({ children, ...props }: { children: ReactElement } & Record<string, unknown>) {
	return cloneElement(children, props);
}
function SectionHandle({
	onBubble,
	render = <section onPointerUp={onBubble} />,
	...props
}: React.ComponentProps<typeof ImageCropperHandle> & { onBubble: Action }) {
	return <ImageCropperHandle {...props} render={render} />;
}
function SectionViewport({ render = <section />, ...props }: React.ComponentProps<typeof ImageCropperViewport>) {
	return <ImageCropperViewport {...props} render={render} />;
}
function Div(props: React.ComponentProps<"div">) {
	return <div {...props} />;
}
function Section(props: React.ComponentProps<"section">) {
	return <section {...props} />;
}
function HoverHandle({ render }: Pick<React.ComponentProps<typeof ImageCropperHandle>, "render">) {
	const [entered, setEntered] = useState(false);
	return (
		<ImageCropperHandle
			position="n"
			data-entered={entered ? "yes" : "no"}
			onPointerEnter={() => flushSync(() => setEntered(true))}
			render={render}
		/>
	);
}
function CloneLayout({ render }: { render: () => ReactElement<{ className?: string }> }) {
	return cloneElement(render(), { className: "cloned-panel" });
}
function ThemedHandle(props: React.ComponentProps<typeof ImageCropperHandle>) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(name, props) => ({ ...props, "data-theme": name })}>
			<ImageCropperHandle {...props} />
		</PartAttributesProvider>
	);
}
type RenderHandle = React.ComponentProps<typeof ImageCropperHandle>["render"];
function SharedHandles({ render }: { render: RenderHandle }) {
	const top = useRef<HTMLDivElement>(null);
	const bottom = useRef<HTMLDivElement>(null);
	function inspect() {
		window.cropEvents.push(
			[top.current?.getAttribute("aria-label"), bottom.current?.getAttribute("aria-label")].join("/"),
		);
	}
	return (
		<>
			<ImageCropperHandle ref={top} position="n" render={render} onPointerUp={inspect} />
			<ImageCropperHandle ref={bottom} position="s" render={render} />
		</>
	);
}
type Action = PointerEventHandler<HTMLElement>;
export function layoutExample(fixture: OwnerFixture, changed: boolean, stale: Action, bubble: Action) {
	const handler = changed ? (fixture.startsWith("cropSlot") ? undefined : bubble) : stale;
	const edge = <ImageCropperHandle position="n" />;
	const photo = <ImageCropperImage alt="Test photo" />;
	function example() {
		switch (fixture) {
			case "cropInsideAddSection":
				return (
					<SectionHandle
						position="n"
						onBubble={stale}
						render={changed ? <section onPointerUp={bubble} /> : undefined}
					/>
				);
			case "cropInsideLocalComponent":
			case "cropInsideLocal":
				return (
					<HoverHandle
						render={(props) => {
							const custom = fixture === "cropInsideLocalComponent";
							const Tag = props["data-entered"] === "yes" ? (custom ? Section : "section") : custom ? Div : "div";
							return <Tag {...props} onPointerUp={bubble} />;
						}}
					/>
				);
			case "cropInsideClonedLabel":
				return (
					<>
						<CloneLayout render={() => <div data-panel="clone" />} />
						<Slot aria-label="Custom top edge" onPointerUp={bubble}>
							<TopHandle />
						</Slot>
					</>
				);
			case "cropInsideOwnTheme":
				return <ThemedHandle position="n" render={changed ? undefined : <section />} onPointerUp={bubble} />;
			case "cropSharedHandles":
			case "cropSharedTags":
				return (
					<SharedHandles
						render={(props) => {
							const Tag = fixture === "cropSharedTags" && props["aria-label"] === "Bottom edge" ? "section" : "div";
							return (
								<Tag
									{...props}
									onPointerUp={(event) => {
										props.onPointerUp?.(event);
										bubble(event);
									}}
								/>
							);
						}}
					/>
				);
			case "cropInsideClonedHandle":
				return (
					<Slot className="slot-handle" onPointerUp={bubble}>
						<ForwardedHandle position="n" />
					</Slot>
				);
			case "cropInsideDefaultSection":
				return (
					<SectionHandle
						position="n"
						onBubble={bubble}
						render={changed ? undefined : <section onPointerUp={stale} />}
					/>
				);
			case "cropInsideDefaultFunction":
				return (
					<SectionHandle
						position="n"
						onBubble={bubble}
						render={changed ? undefined : (props) => <section {...props} onPointerUp={stale} />}
					/>
				);
			case "cropInsideThemedSwap":
				return (
					<PartAttributesProvider
						primitive={imageCropper}
						attributes={(slot, props) => ({ ...props, "data-theme": slot })}
					>
						<ImageCropperHandle
							position="n"
							onPointerUp={bubble}
							render={(props) => (changed ? <section {...props} /> : <div {...props} />)}
						/>
					</PartAttributesProvider>
				);
			case "cropInsideThemedHandle":
				return (
					<PartAttributesProvider
						primitive={imageCropper}
						attributes={(slot, props) => ({ ...props, "data-theme": slot })}
					>
						<ForwardedHandle position="n" onPointerUp={bubble} />
					</PartAttributesProvider>
				);
			case "cropSlotLayout":
			case "cropInsideLayout":
				return <Layout render={(child) => <div onPointerUp={handler}>{child}</div>}>{edge}</Layout>;
			case "cropInsideDropSection":
				return (
					<ForwardedHandle
						position="n"
						render={changed ? undefined : (props) => <section {...props} onPointerUp={stale} />}
					/>
				);
			case "cropInsideDropKey":
				return <ForwardedHandle position="n" render={changed ? undefined : <div key="custom" onPointerUp={stale} />} />;
			case "cropInsideFixedJsx":
				return (
					<TopHandle
						render={changed ? (props) => <div {...props} onPointerUp={bubble} /> : <div onPointerUp={stale} />}
					/>
				);
			case "cropRemovePlain":
				return <Frame>{!changed && edge}</Frame>;
			case "cropRemoveFrame":
				return <Container render={Frame}>{!changed && edge}</Container>;
			case "cropLayoutFocus":
				return <Container render={Frame}>{edge}</Container>;
		}
	}
	if (fixture === "cropSlotCustomViewport" || fixture === "cropInsideCustomViewport")
		return (
			<Viewport render={(props) => <div {...props} onPointerUp={handler} />}>
				{photo}
				{edge}
			</Viewport>
		);
	if (fixture === "cropInsideAddViewport" || fixture === "cropInsideDropViewport") {
		const explicit = changed === (fixture === "cropInsideAddViewport");
		return (
			<SectionViewport render={explicit ? <section /> : undefined}>
				{photo}
				<ImageCropperHandle position="n" onPointerUp={bubble} />
			</SectionViewport>
		);
	}
	if (fixture.endsWith("Pair")) {
		const swap = fixture === "cropInsideFixedPair" || fixture === "cropSlotForwardPair";
		const Tag = swap && changed ? "section" : "div";
		const render: React.ComponentProps<typeof ImageCropperHandle>["render"] = (props) => (
			<Tag {...props} onPointerUp={handler} />
		);
		return (
			<Viewport>
				{photo}
				{fixture.endsWith("FixedPair") ? (
					<TopHandle render={render} />
				) : (
					<ForwardedHandle position="n" render={render} />
				)}
			</Viewport>
		);
	}
	const handle = example();
	if (handle)
		return (
			<ImageCropperViewport>
				{photo}
				{handle}
			</ImageCropperViewport>
		);
}

export function confirmControls(fixture: OwnerFixture, locked: boolean, toggle: () => void) {
	const confirm = <ImageCropperConfirm>Confirm</ImageCropperConfirm>;
	if (fixture !== "cropSlottedConfirm") return confirm;
	return (
		<>
			<button type="button" onClick={toggle}>
				{locked ? "Unlock" : "Lock"}
			</button>
			<Slot disabled={locked}>{confirm}</Slot>
		</>
	);
}
