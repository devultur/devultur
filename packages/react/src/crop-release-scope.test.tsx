// @vitest-environment jsdom
import { type ComponentProps, createContext, Fragment } from "react";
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
