// @vitest-environment jsdom
import { cloneElement, type ReactElement } from "react";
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
function Shell({ children }: { children: ReactElement }) {
	return <aside>{children}</aside>;
}
it.each(
	["new", "drop", "move", "nested", "nested-replace"].flatMap((shape) =>
		[false, true].flatMap((keyed) => phases.map((phase) => ({ shape, phase, keyed }))),
	),
)("regroup $shape $phase keyed=$keyed", async ({ shape, phase, keyed }) => {
	await checkRelease(phase, (changed, bubble, stale) => {
		const top = <SdkHandle key={keyed ? "n" : undefined} position="n" />;
		const west = <SdkHandle key={keyed ? "w" : undefined} position="w" />;
		const south = <SdkHandle position="s" />;
		if (shape === "new")
			return (
				<Theme>
					{changed ? (
						<div onPointerUp={bubble}>
							{top}
							{west}
						</div>
					) : (
						top
					)}
				</Theme>
			);
		if (shape === "drop")
			return (
				<Theme>
					{!changed ? (
						<div onPointerUp={stale}>
							{top}
							{west}
						</div>
					) : (
						cloneElement(top, { onPointerUp: bubble })
					)}
				</Theme>
			);
		if (shape === "move")
			return (
				<Theme>
					<div key={keyed ? "left" : undefined} onPointerUp={stale}>
						{!changed && top}
						{west}
						<SdkHandle position="e" />
					</div>
					<div key={keyed ? "right" : undefined} onPointerUp={bubble}>
						{south}
						{changed && top}
						<SdkHandle position="ne" />
					</div>
				</Theme>
			);
		const group = (
			<Shell>
				<CloneGroup adjust={changed ? bubble : stale}>
					{top}
					{west}
				</CloneGroup>
			</Shell>
		);
		return (
			<Theme>
				{south}
				{changed || shape === "nested-replace" ? (
					group
				) : (
					<>
						{top}
						{west}
					</>
				)}
			</Theme>
		);
	});
});
