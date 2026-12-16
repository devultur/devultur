import {
	Children,
	type ComponentProps,
	cloneElement,
	isValidElement,
	type PointerEventHandler,
	type ReactNode,
} from "react";
import { ImageCropperHandle, ImageCropperImage, ImageCropperViewport } from "@devultur/react/image-cropper";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as Handle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import type { OwnerFixture } from "../fixtures";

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
	if (!fixture.startsWith("cropTheme")) return;
	function edge() {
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
