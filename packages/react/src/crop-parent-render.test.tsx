// @vitest-environment jsdom
import type { ComponentProps, ReactNode } from "react";
import { cleanup } from "@testing-library/react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { ImageCropperHandle as Edge } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkRelease, phases } from "./crop-test-owners";

beforeEach(() => {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
it.each(
	phases.flatMap((phase) => [false, true].flatMap((theme) => [false, true].map((group) => ({ phase, theme, group })))),
)("resolves group=$group theme=$theme phase=$phase", async ({ phase, theme, group }) => {
	const events: string[] = [];
	function edge(props: ComponentProps<"div">) {
		return <div {...props} onPointerUp={() => events.push("edge")} />;
	}
	function Theme({ children }: { children: ReactNode }) {
		return (
			<PartAttributesProvider
				primitive={imageCropper}
				attributes={(slot, props) => ({
					...props,
					"data-theme": slot,
					...(slot === "handle" && theme ? { render: edge } : {}),
				})}
			>
				{children}
			</PartAttributesProvider>
		);
	}
	await checkRelease(phase, (changed, bubble) => {
		const top = <Edge position="n" key="n" {...(theme ? {} : { render: edge })} />;
		const west = <Edge position="w" key="w" />;
		function onUp() {
			events.push("up");
			bubble();
		}
		if (group)
			return (
				<Theme>
					{changed ? (
						<section onPointerUp={onUp}>
							{top}
							{west}
						</section>
					) : (
						<>
							{top}
							{west}
						</>
					)}
				</Theme>
			);
		return (
			<Theme>
				{changed ? <aside onPointerUp={onUp}>{top}</aside> : top}
				{west}
			</Theme>
		);
	});
	expect(events).toEqual(["edge", "up"]);
});
