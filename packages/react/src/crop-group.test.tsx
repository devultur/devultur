// @vitest-environment jsdom
import { cloneElement, Fragment, type ReactElement } from "react";
import { cleanup } from "@testing-library/react";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { afterEach, beforeEach, it, vi } from "vitest";
import { checkRelease, phases, Theme } from "./crop-test-owners";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});
type Handle = ReactElement<{ onPointerUp?: () => void; position?: string }>;
function CloneGroup({ children, adjust }: { children: Handle[]; adjust: () => void }) {
	return <div>{children.map((child) => cloneElement(child, { key: child.props.position, onPointerUp: adjust }))}</div>;
}
function Attach({ children, adjust }: { children: Handle; adjust: () => void }) {
	return cloneElement(children, { onPointerUp: adjust });
}
function Fixed({ onPointerUp }: { onPointerUp: () => void }) {
	return <SdkHandle position="n" onPointerUp={onPointerUp} />;
}
it.each(
	["retain", "remove", "insert", "fixed", "clone", "multi"].flatMap((layout) =>
		[true, false].flatMap((keyed) => phases.map((phase) => ({ layout, keyed, phase }))),
	),
)("changed group $layout $phase $keyed", async ({ layout, keyed, phase }) => {
	await checkRelease(phase, (changed, bubble, stale) => {
		const south = <SdkHandle position="s" onPointerUp={stale} />;
		const west = <SdkHandle position="w" onPointerUp={stale} />;
		const local = changed ? bubble : stale;
		const north = <SdkHandle position="n" />;
		if (layout === "fixed" || layout === "clone") {
			const top =
				layout === "fixed" ? (
					<Fixed onPointerUp={local} />
				) : changed ? (
					<Attach adjust={bubble}>{north}</Attach>
				) : (
					<SdkHandle position="n" onPointerUp={stale} />
				);
			return (
				<Theme>
					{top}
					<div>
						{south}
						{west}
					</div>
				</Theme>
			);
		}
		if (layout === "multi")
			return (
				<Theme>
					{south}
					<CloneGroup adjust={local}>
						{north}
						{west}
					</CloneGroup>
				</Theme>
			);
		const nested = layout === "retain" || changed === (layout === "insert");
		const group = (
			<div key={keyed ? "edges" : undefined} onPointerUp={local}>
				{north}
				{west}
			</div>
		);
		return (
			<Theme>
				{nested ? (
					<>
						{south}
						{group}
					</>
				) : (
					<>
						{south}
						<SdkHandle position="n" onPointerUp={local} />
						{west}
					</>
				)}
			</Theme>
		);
	});
});

it.each(
	["keys", "div", "fragment", "group"].flatMap((shape) => phases.map((phase) => ({ shape, phase }))),
)("resolves nested $shape in $phase", async ({ shape, phase }) => {
	await checkRelease(phase, (changed, bubble, stale) => {
		const top = <SdkHandle key="edge" position="n" onPointerUp={changed ? bubble : stale} />;
		const other = <SdkHandle key="edge" position="s" onPointerUp={stale} />;
		if (shape === "keys")
			return (
				<Theme>
					<div>
						{top}
						<SdkHandle position="w" />
					</div>
					<div>
						{other}
						<SdkHandle position="e" />
					</div>
				</Theme>
			);
		const edge = changed ? (
			<Attach adjust={bubble}>
				<SdkHandle position="n" />
			</Attach>
		) : (
			top
		);
		const sibling =
			shape === "group" ? (
				<div>
					{other}
					<SdkHandle position="e" />
				</div>
			) : (
				other
			);
		return (
			<Theme>
				{shape === "fragment" ? <Fragment key="wrap">{edge}</Fragment> : <div>{edge}</div>}
				{sibling}
			</Theme>
		);
	});
});
it.each(
	["change-key", "custom", "clone", "switch", "single-div", "single-clone", "single-custom"].flatMap((shape) =>
		phases.map((phase) => ({ shape, phase })),
	),
)("local edge $shape $phase", async ({ shape, phase }) => {
	function Wrapper({ children, adjust }: { children: ReactElement[]; adjust: () => void }) {
		return <div onPointerUp={adjust}>{children}</div>;
	}
	await checkRelease(phase, (changed, bubble, stale) => {
		const north = (
			<SdkHandle
				position="n"
				key={shape === "change-key" ? (changed ? "updated" : "edge") : "north"}
				onPointerUp={shape === "change-key" ? (changed ? bubble : stale) : undefined}
			/>
		);
		const south = <SdkHandle position="s" key="edge" onPointerUp={stale} />;
		const west = <SdkHandle position="w" key="w" />;
		const east = <SdkHandle position="e" key="e" />;
		if (shape === "change-key")
			return (
				<Theme>
					<div>
						{north}
						{west}
					</div>
					<div>
						{south}
						{east}
					</div>
				</Theme>
			);
		const group =
			shape === "custom" ? (
				<Wrapper adjust={bubble}>
					{north}
					{west}
				</Wrapper>
			) : (
				<CloneGroup adjust={bubble}>
					{north}
					{west}
				</CloneGroup>
			);
		if (shape.startsWith("single-")) {
			const children = (
				<>
					{north}
					{west}
				</>
			);
			return (
				<Theme>
					{!changed ? (
						children
					) : shape === "single-div" ? (
						<div onPointerUp={bubble}>
							{north}
							{west}
						</div>
					) : shape === "single-custom" ? (
						<Wrapper adjust={bubble}>
							{north}
							{west}
						</Wrapper>
					) : (
						group
					)}
				</Theme>
			);
		}
		if (shape === "switch")
			return (
				<Theme>
					{south}
					{changed ? (
						group
					) : (
						<Wrapper adjust={stale}>
							{north}
							{west}
						</Wrapper>
					)}
				</Theme>
			);
		return (
			<Theme>
				{changed ? (
					<>
						{south}
						{group}
					</>
				) : (
					<>
						{south}
						{north}
						{west}
					</>
				)}
			</Theme>
		);
	});
});
it.each(
	["jsx", "function", "container", "composed"].flatMap((shape) => phases.map((phase) => ({ shape, phase }))),
)("shared listener $shape in $phase", async ({ shape, phase }) => {
	function Parent({ children, adjust }: { children: ReactElement[]; adjust?: () => void }) {
		return <div onPointerUp={adjust}>{children}</div>;
	}
	await checkRelease(phase, (changed, bubble, stale) => {
		const nested = shape === "container";
		const render =
			shape === "function" ? (
				(props: React.ComponentProps<"div">) => <div {...props} onPointerUp={changed ? bubble : stale} />
			) : (
				<div onPointerUp={changed ? bubble : stale} />
			);
		const top = <SdkHandle key="n" position="n" render={nested ? undefined : render} />;
		const north = nested ? <aside>{top}</aside> : top;
		const west = <SdkHandle key="w" position="w" />;
		const group = changed ? (
			<Parent adjust={nested ? bubble : undefined}>
				{north}
				{west}
			</Parent>
		) : (
			<>
				{north}
				{west}
			</>
		);
		return (
			<Theme>
				{shape === "composed" ? <SdkHandle position="s" /> : null}
				{group}
			</Theme>
		);
	});
});
