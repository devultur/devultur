// @vitest-environment jsdom
import {
	type ComponentProps,
	cloneElement,
	Fragment,
	type PointerEventHandler,
	type ReactElement,
	type ReactNode,
} from "react";
import { cleanup } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, it, vi } from "vitest";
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

type Action = () => void;
type Child = ReactElement<{ onPointerUp?: PointerEventHandler<HTMLElement> }>;
function Shell({ children, action, mode }: { children: Child; action: Action; mode: string }) {
	if (mode === "deeper")
		return (
			<section onPointerUp={action}>
				<aside>{children}</aside>
			</section>
		);
	if (mode === "group")
		return (
			<section onPointerUp={action}>
				<Fragment key="new">{children}</Fragment>
			</section>
		);
	if (mode === "own") return <aside onPointerUp={action}>{children}</aside>;
	if (mode === "clone") return cloneElement(children, { onPointerUp: action });
	return cloneElement(children, {
		onPointerUp: (event) => {
			children.props.onPointerUp?.(event);
			action();
		},
	});
}
function Other({ children }: { children: ReactNode }) {
	return <section>{children}</section>;
}
const variants = [
	"new-clone",
	"new-compose",
	"swap-clone",
	"swap-compose",
	"swap-own",
	"swap-deeper",
	"swap-group",
	"insert-keyed",
	"drop-keyed",
	"insert-fragment",
	"drop-fragment",
	"insert-same",
	"drop-same",
	"insert-reorder",
	"drop-reorder",
	"remove-own",
	"remove-clone",
	"remove-compose",
	"replace-own",
	"replace-clone",
	"replace-compose",
] as const;
type Mode = (typeof variants)[number];
function Layout({
	mode,
	changed,
	bubble,
	stale,
	...props
}: ComponentProps<"section"> & { mode: Mode; changed: boolean; bubble: Action; stale: Action }) {
	const [operation, kind] = mode.split("-");
	if (operation === "new" || operation === "swap") {
		const edge = <section {...props} />;
		if (changed)
			return (
				<Shell mode={kind!} action={bubble}>
					{edge}
				</Shell>
			);
		return operation === "swap" ? <Other>{edge}</Other> : edge;
	}
	if (operation === "remove" || operation === "replace") {
		const edge = <section {...props} onPointerUp={changed ? bubble : undefined} />;
		if (!changed)
			return (
				<Shell mode={kind!} action={stale}>
					{edge}
				</Shell>
			);
		return operation === "remove" ? edge : <Other>{edge}</Other>;
	}
	const control = <section {...props} />;
	const deeper = operation === "insert" ? changed : !changed;
	function children() {
		if (!deeper) return control;
		if (kind === "fragment") return <Fragment key="extra">{control}</Fragment>;
		if (kind === "same") return <div onPointerUp={stale}>{control}</div>;
		return <aside>{control}</aside>;
	}
	const outer = (
		<div key={kind === "same" ? undefined : "outer"} onPointerUp={changed ? bubble : stale}>
			{children()}
		</div>
	);
	if (kind !== "reorder") return outer;
	const decoration = <div key="decor" onPointerUp={stale} />;
	return changed ? (
		<>
			{decoration}
			{outer}
		</>
	) : (
		<>
			{outer}
			{decoration}
		</>
	);
}
const locations = ["root", "viewport", "selection", "handle"] as const;
it.each(
	variants.flatMap((mode) => locations.flatMap((location) => phases.map((phase) => ({ location, phase, mode })))),
)("updates $mode on $location at $phase", async ({ mode, location, phase }) => {
	const host = (changed: boolean, bubble: Action, stale: Action) => (
		<Layout mode={mode} changed={changed} bubble={bubble} stale={stale} />
	);
	await checkRelease(
		phase,
		(changed, bubble, stale) => {
			const Edge = phase === "preview" ? ImageCropperHandle : SdkHandle;
			const edge = <Edge position="n" />;
			if (location === "root") return <Theme>{edge}</Theme>;
			const template = host(changed, bubble, stale);
			if (location === "handle")
				return (
					<Theme>
						<Edge position="n" render={template} />
					</Theme>
				);
			const Frame = location === "viewport" ? ImageCropperViewport : ImageCropperSelection;
			return (
				<Theme>
					<Frame render={template}>{edge}</Frame>
				</Theme>
			);
		},
		"handle",
		false,
		location === "root" ? host : undefined,
	);
});
