import {
	Children,
	type ComponentProps,
	cloneElement,
	isValidElement,
	type PointerEventHandler,
	type ReactNode,
} from "react";
import {
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@devultur/react/image-cropper";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as Handle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import type { OwnerFixture } from "../fixtures";
import { ResolvedControls } from "./crop-resolved";

type HandleProps = ComponentProps<typeof Handle>;
type Action = PointerEventHandler<HTMLElement>;

function Controls({ children, bubble }: { children: ReactNode; bubble: Action }) {
	return Children.map(children, (child) =>
		isValidElement<HandleProps>(child) && child.type === ImageCropperHandle
			? cloneElement(child, { "aria-label": "Custom top edge", onPointerUp: bubble })
			: child,
	);
}

function Theme({ children }: { children: ReactNode }) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(name, props) => ({ ...props, "data-theme": name })}>
			{children}
		</PartAttributesProvider>
	);
}
function ThemedHandle(props: HandleProps) {
	return (
		<Theme>
			<Handle {...props} />
		</Theme>
	);
}
function SectionHandle({ render, onPointerUp, ...props }: HandleProps) {
	return (
		<Theme>
			<Handle {...props} render={render ?? <section onPointerUp={onPointerUp} />} />
		</Theme>
	);
}
function DefaultSection({
	onBubble,
	render = <section onPointerUp={onBubble} />,
	...props
}: HandleProps & { onBubble: Action }) {
	return (
		<Theme>
			<Handle {...props} render={render} />
		</Theme>
	);
}
function OnlyHandle({ children }: { children: React.ReactElement }) {
	return children.type === Handle ? children : null;
}

export function ownerTheme(fixture: OwnerFixture, owner: ReactNode) {
	if (!fixture.startsWith("cropProvider")) return owner;
	return (
		<PartAttributesProvider
			primitive={imageCropper}
			attributes={(slot, props) => {
				if (slot !== "handle" && slot !== "selection" && slot !== "viewport") return props;
				const { render: _original, ...rest } = props;
				if (fixture === "cropProviderOmit") return rest;
				if (fixture === "cropProviderInherited") return Object.assign(Object.create({ render: <aside /> }), rest);
				return { ...rest, render: fixture === "cropProviderClear" ? undefined : <article /> };
			}}
		>
			{owner}
		</PartAttributesProvider>
	);
}
function localRender(fixture: OwnerFixture, changed: boolean): HandleProps["render"] {
	switch (fixture) {
		case "cropThemeTag":
			return changed ? <div /> : <section />;
		case "cropThemeKey":
			return <section key={changed ? "second" : "first"} />;
		case "cropThemeParentDrop":
			return changed ? undefined : <section />;
		case "cropThemeParentAdd":
		case "cropThemeAdd":
			return changed ? <section /> : undefined;
		case "cropThemeFunction":
			return (props) => (changed ? <div {...props} /> : <section {...props} />);
		case "cropThemeMixed":
			return changed ? (props) => <div {...props} /> : <section />;
		case "cropThemeElement":
			return changed ? <div /> : (props) => <section {...props} />;
		case "cropThemeDrop":
			return changed ? undefined : (props) => <section {...props} />;
	}
}
export function themePanel(fixture: OwnerFixture, row: number, stale: Action, bubble: Action) {
	if (fixture.startsWith("cropThemeResolved"))
		return <ResolvedControls fixture={fixture} row={row} stale={stale} bubble={bubble} />;
	if (fixture.startsWith("cropProvider"))
		return (
			<ImageCropperViewport render={<section />}>
				<ImageCropperImage alt="Photo" />
				<ImageCropperSelection render={(props) => <section {...props} />} />
				<ImageCropperHandle position="n" render={<section />} />
			</ImageCropperViewport>
		);
	if (!fixture.startsWith("cropTheme")) return;
	function edge() {
		switch (fixture) {
			case "cropThemeCallback":
			case "cropThemeBareCallback":
				return (
					<DefaultSection
						position="n"
						onBubble={bubble}
						render={
							row === 44 ? undefined : <section onPointerUp={fixture === "cropThemeCallback" ? stale : undefined} />
						}
					/>
				);
			case "cropThemeFiltered":
				return (
					<OnlyHandle>
						<Handle position="n" />
					</OnlyHandle>
				);
			case "cropThemeCaptureProps":
				return (
					<ThemedHandle
						position="n"
						onPointerDownCapture={() => {}}
						onKeyDownCapture={() => {}}
						render={row === 39 ? undefined : <section />}
					/>
				);
			case "cropThemeDoubleClick":
				return <ThemedHandle position="n" onDoubleClick={() => {}} render={row === 39 ? undefined : <section />} />;
		}
		if (fixture === "cropThemeTyped")
			return (
				<Controls bubble={bubble}>
					<ImageCropperHandle position="n" />
				</Controls>
			);
		if (fixture === "cropThemeDefault" || fixture === "cropThemeBare") {
			const explicit = fixture === "cropThemeDefault" ? <section onPointerUp={stale} /> : <section />;
			return <SectionHandle position="n" onPointerUp={bubble} render={row === 44 ? undefined : explicit} />;
		}
		return (
			<ThemedHandle
				position="n"
				render={localRender(fixture, row === 39)}
				onPointerUp={fixture.startsWith("cropThemeParent") ? undefined : bubble}
			/>
		);
	}
	return (
		<ImageCropperViewport>
			<ImageCropperImage alt="Photo" />
			{edge()}
		</ImageCropperViewport>
	);
}
