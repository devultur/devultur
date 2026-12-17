import { type ComponentProps, createContext, Fragment, type PointerEventHandler } from "react";
import {
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "@ui-sdk/react/image-cropper";
import type { OwnerFixture } from "../fixtures";

type Action = PointerEventHandler<HTMLElement>;
type Props = ComponentProps<"section"> & { adjust?: Action };
const Context = createContext(false);
function Direct({ adjust, onPointerUp, ...props }: Props) {
	return (
		<section
			{...props}
			onPointerUp={(event) => {
				adjust?.(event);
				onPointerUp?.(event);
			}}
		/>
	);
}
function Wrapped({ adjust, onPointerUp, ...props }: Props) {
	return (
		<div>
			<aside>
				<section
					{...props}
					onPointerUp={(event) => {
						adjust?.(event);
						onPointerUp?.(event);
					}}
				/>
			</aside>
		</div>
	);
}
function Previous({ adjust, onPointerUp, ...props }: Props) {
	return (
		<article
			{...props}
			onPointerUp={(event) => {
				adjust?.(event);
				onPointerUp?.(event);
			}}
		/>
	);
}
function Group(props: Props) {
	return (
		<Fragment key="scope">
			<section {...props} />
		</Fragment>
	);
}
function Provider(props: Props) {
	return (
		<Context.Provider value>
			<section {...props} />
		</Context.Provider>
	);
}
function Stable({
	fixture,
	changed,
	adjust,
	onPointerUp,
	...props
}: Props & { fixture: OwnerFixture; changed: boolean }) {
	const Tag = changed && fixture.includes("Tag") ? "article" : "section";
	const key = fixture.includes("Key") ? String(changed) : "host";
	const control = (
		<Tag
			{...props}
			key={key}
			onPointerUp={(event) => {
				adjust?.(event);
				onPointerUp?.(event);
			}}
		/>
	);
	if ((fixture.includes("Insert") && !changed) || (fixture.includes("Drop") && changed)) return control;
	if (fixture.includes("Provider")) return <Context.Provider value>{control}</Context.Provider>;
	if (fixture.includes("Decorated")) return <div data-slot="decoration">{control}</div>;
	if (fixture.includes("Adjacent"))
		return (
			<>
				<span aria-hidden="true" />
				{control}
				<span aria-hidden="true" />
			</>
		);
	return <Fragment>{control}</Fragment>;
}
function updatesChild(fixture: OwnerFixture) {
	if (fixture.includes("Stable")) return false;
	return fixture.includes("Fragment") || fixture.includes("Provider");
}
function adjustment(fixture: OwnerFixture, changed: boolean, bubble: Action, stale: Action) {
	if (changed) return fixture.endsWith("Remove") ? undefined : bubble;
	return fixture.endsWith("Add") ? undefined : stale;
}
function template(fixture: OwnerFixture, changed: boolean, bubble: Action, stale: Action) {
	const adjust = updatesChild(fixture) ? undefined : adjustment(fixture, changed, bubble, stale);
	if (fixture.includes("Stable")) return <Stable fixture={fixture} changed={changed} adjust={adjust} />;
	if (fixture.includes("Incoming")) return changed ? <Wrapped adjust={adjust} /> : <Direct adjust={adjust} />;
	if (changed) return <Direct adjust={adjust} />;
	if (fixture.includes("Fragment")) return <Group />;
	if (fixture.includes("Provider")) return <Provider />;
	return <Wrapped adjust={adjust} />;
}
export function scopeRoot(fixture: OwnerFixture, changed: boolean, bubble: Action, stale: Action) {
	return fixture.includes("ScopeRoot") ? template(fixture, changed, bubble, stale) : undefined;
}
export function ScopeChange({
	fixture,
	changed,
	bubble,
	stale,
}: {
	fixture: OwnerFixture;
	changed: boolean;
	bubble: Action;
	stale: Action;
}) {
	const host = template(fixture, changed, bubble, stale);
	const adjust = adjustment(fixture, changed, bubble, stale);
	const inner = changed ? <Direct adjust={adjust} /> : <Previous adjust={adjust} />;
	const handle = <ImageCropperHandle position="n" render={updatesChild(fixture) ? inner : undefined} />;
	if (fixture.includes("ScopeRoot")) return handle;
	if (fixture.includes("ScopeViewport"))
		return (
			<ImageCropperViewport render={host}>
				<ImageCropperImage alt="Photo" />
				{handle}
			</ImageCropperViewport>
		);
	if (fixture.includes("ScopeSelection")) return <ImageCropperSelection render={host}>{handle}</ImageCropperSelection>;
	return <ImageCropperHandle position="n" render={host} />;
}
