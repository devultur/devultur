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
