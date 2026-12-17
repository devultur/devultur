// @vitest-environment jsdom
import { type ComponentProps, createContext, Fragment, type ReactNode } from "react";
import { cleanup } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkRelease, phases, Theme } from "./crop-test-owners";
import { ImageCropperHandle, ImageCropperSelection, ImageCropperViewport } from "./parts/image-cropper";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const Layer = createContext(false);
type Props = ComponentProps<"section"> & { adjust?: () => void };
function Direct({ adjust, onPointerUp, ...props }: Props) {
	return (
		<section
			{...props}
			onPointerUp={(event) => {
				adjust?.();
				onPointerUp?.(event);
			}}
		/>
	);
}
function Html({ adjust, onPointerUp, ...props }: Props) {
	return (
		<div>
			<aside>
				<section
					{...props}
					onPointerUp={(event) => {
						adjust?.();
						onPointerUp?.(event);
					}}
				/>
			</aside>
		</div>
	);
}
function Group(props: Props) {
	return (
		<Fragment key="host">
			<section {...props} />
		</Fragment>
	);
}
function Provider(props: Props) {
	return (
		<Layer.Provider value>
			<section {...props} />
		</Layer.Provider>
	);
}
function Other({ adjust, onPointerUp, ...props }: Props) {
	return (
		<article
			{...props}
			onPointerUp={(event) => {
				adjust?.();
				onPointerUp?.(event);
			}}
		/>
	);
}
const locations = ["handle", "selection", "viewport", "root"] as const;
const shapes = ["html", "incoming", "fragment", "provider", "nested"] as const;
const cases = locations.flatMap((location) =>
	shapes.flatMap((shape) => {
		const child = shape === "fragment" || shape === "provider" || shape === "nested";
		if (child && location === "handle") return [];
		return phases.flatMap((phase) =>
			["add", "remove", "replace"].map((edit) => ({ location, shape, phase, edit, child })),
		);
	}),
);
it.each(cases)("resolves $edit in $shape around $location at $phase", async ({
	location,
	shape,
	phase,
	edit,
	child,
}) => {
	const First = shape === "fragment" ? Group : shape === "provider" ? Provider : shape === "incoming" ? Direct : Html;
	const Last = shape === "incoming" ? Html : Direct;
	const current = (changed: boolean, bubble: () => void, stale: () => void) => {
		if (changed) return edit === "remove" ? undefined : bubble;
		return edit === "add" ? undefined : stale;
	};
	const Handle = phase === "capture" ? ImageCropperHandle : SdkHandle;

	const root =
		location === "root"
			? (changed: boolean, bubble: () => void, stale: () => void) => {
					const adjust = child ? undefined : current(changed, bubble, stale);
					return changed ? <Last adjust={adjust} /> : <First adjust={adjust} />;
				}
			: undefined;
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const action = current(changed, bubble, stale);
			const adjust = child ? undefined : action;
			const host = changed ? <Last adjust={adjust} /> : <First adjust={adjust} />;
			const inner = changed ? <Direct adjust={action} /> : <Other adjust={action} />;
			const edge = <Handle position="n" render={child ? inner : undefined} />;
			if (location === "root") return <Theme>{edge}</Theme>;
			if (location === "handle")
				return (
					<Theme>
						<Handle position="n" render={host} />
					</Theme>
				);
			const Frame = location === "selection" ? ImageCropperSelection : ImageCropperViewport;
			return (
				<Theme>
					<Frame render={host}>{edge}</Frame>
				</Theme>
			);
		},
		edit === "remove" ? "parent" : "handle",
		false,
		root,
	);
});

function Shell({ children }: { children: ReactNode }) {
	return <div>{children}</div>;
}
const transitions = [
	"remove-equal",
	"add-equal",
	"reorder-keyed",
	"reorder-plain",
	"overlay-tag",
	"overlay-sibling-key",
	"remove-custom",
	"add-custom",
	"nested-custom-key",
	"component-sibling-tag",
	"fragment-tag",
	"provider-tag",
	"html-tag",
	"fragment-key",
	"provider-key",
	"nested-key",
	"adjacent-tag",
	"adjacent-key",
	"decorated-key",
	"add-adjacent",
	"remove-adjacent",
	"add-fragment",
	"remove-fragment",
	"add-provider",
	"remove-provider",
	"add-html",
	"remove-html",
] as const;
type Transition = (typeof transitions)[number];
function Stable({
	onDecoration,
	transition,
	changed,
	adjust,
	onPointerUp,
	...props
}: Props & { transition: Transition; changed: boolean; onDecoration: () => void }) {
	const Tag = changed && transition.endsWith("-tag") ? "article" : "section";
	const key = transition.endsWith("-key") ? String(changed) : "host";
	const control = (
		<Tag
			{...props}
			key={key}
			onPointerUp={(event) => {
				adjust?.();
				onPointerUp?.(event);
			}}
		/>
	);
	if ((transition.startsWith("add-") && !changed) || (transition.startsWith("remove-") && changed)) return control;
	if (transition.endsWith("equal")) return <section key="host">{control}</section>;
	if (transition.startsWith("reorder")) {
		const keyed = transition === "reorder-keyed";
		const group = (
			<div key={keyed ? "group" : undefined} onPointerUp={changed ? undefined : () => adjust?.()}>
				{control}
			</div>
		);
		const sibling = <div key={keyed ? "sibling" : undefined} onPointerUp={onDecoration} />;
		return changed ? (
			<>
				{sibling}
				{group}
			</>
		) : (
			<>
				{group}
				{sibling}
			</>
		);
	}
	if (transition === "overlay-tag") return <div data-slot="image-cropper-overlay">{control}</div>;
	if (transition === "overlay-sibling-key")
		return (
			<>
				<div data-slot="image-cropper-overlay" />
				{control}
			</>
		);
	if (transition === "component-sibling-tag")
		return (
			<>
				<Shell>
					<span />
				</Shell>
				<Shell>{control}</Shell>
			</>
		);
	if (transition.includes("custom")) return <Shell>{control}</Shell>;
	if (transition.includes("adjacent"))
		return (
			<>
				<span aria-hidden="true" />
				{control}
				<span aria-hidden="true" />
			</>
		);
	if (transition === "decorated-key") return <div data-slot="decoration">{control}</div>;
	if (transition.includes("fragment")) return <Fragment>{control}</Fragment>;
	if (transition.includes("provider")) return <Layer.Provider value>{control}</Layer.Provider>;
	if (transition === "nested-key")
		return (
			<Layer.Provider value>
				<Fragment key="group">
					<div>{control}</div>
				</Fragment>
			</Layer.Provider>
		);
	return <div>{control}</div>;
}
const stableCases = transitions.flatMap((transition) =>
	locations.flatMap((location) =>
		phases.flatMap((phase) => ["add", "remove", "replace"].map((edit) => ({ transition, location, phase, edit }))),
	),
);
it.each(stableCases)("tracks $edit through $transition on $location at $phase", async ({
	transition,
	location,
	phase,
	edit,
}) => {
	const onDecoration = vi.fn();
	function host(changed: boolean, bubble: () => void, stale: () => void) {
		const initial = edit === "add" ? undefined : stale;
		const active = edit === "remove" ? undefined : bubble;
		return (
			<Stable
				onDecoration={onDecoration}
				transition={transition}
				changed={changed}
				adjust={changed ? active : initial}
			/>
		);
	}
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const Handle = phase === "capture" ? ImageCropperHandle : SdkHandle;
			const edge = <Handle position="n" />;
			if (location === "root") return <Theme>{edge}</Theme>;
			const template = host(changed, bubble, stale);
			if (location === "handle")
				return (
					<Theme>
						<Handle position="n" render={template} />
					</Theme>
				);
			const Frame = location === "selection" ? ImageCropperSelection : ImageCropperViewport;
			return (
				<Theme>
					<Frame render={template}>{edge}</Frame>
				</Theme>
			);
		},
		edit === "remove" ? "parent" : "handle",
		false,
		location === "root" ? host : undefined,
	);
	expect(onDecoration).not.toHaveBeenCalled();
});
