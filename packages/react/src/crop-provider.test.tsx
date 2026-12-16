// @vitest-environment jsdom

import type { ComponentProps, ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { settle } from "@ui-sdk/core/testing";
import { ImageCropperHandle as SdkHandle } from "@ui-sdk/react/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { afterEach, expect, it } from "vitest";
import {
	ImageCropper,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	ImageCropperViewport,
} from "./parts/image-cropper";

afterEach(cleanup);
function Theme({ children }: { children: ReactNode }) {
	return (
		<PartAttributesProvider primitive={imageCropper} attributes={(slot, props) => ({ ...props, "data-theme": slot })}>
			{children}
		</PartAttributesProvider>
	);
}
function Edge() {
	return <ImageCropperHandle position="n" />;
}
it.each([true, false])("inherits the provider outside=%s", (outside) => {
	const view = (
		<ImageCropperViewport>
			<ImageCropperImage alt="Photo" />
			<Edge />
		</ImageCropperViewport>
	);
	const root = <ImageCropper src="/photo.png">{outside ? view : <Theme>{view}</Theme>}</ImageCropper>;
	render(outside ? <Theme>{root}</Theme> : root);
	expect(screen.getByRole("img").getAttribute("data-theme")).toBe("image");
});

const slots = ["viewport", "selection", "handle"] as const;
const edits = ["omit", "clear", "replace", "inherited"] as const;
const inputs = slots.flatMap((slot) =>
	edits.flatMap((edit) => ["jsx", "function"].map((mode) => ({ slot, edit, mode }))),
);
it.each(inputs)("applies $edit to the $slot $mode renderer", async ({ slot, edit, mode }) => {
	const custom = mode === "jsx" ? <section /> : (props: ComponentProps<"div">) => <section {...props} />;
	const { container } = render(
		<PartAttributesProvider
			primitive={imageCropper}
			attributes={(name, props) => {
				if (name !== slot) return props;
				const { render: _render, ...others } = props;
				if (edit === "omit") return others;
				if (edit === "inherited") return Object.assign(Object.create({ render: <aside /> }), others);
				return { ...others, render: edit === "clear" ? undefined : <article /> };
			}}
		>
			<ImageCropper src="/photo.png">
				<ImageCropperViewport render={slot === "viewport" ? custom : undefined}>
					<ImageCropperImage alt="Photo" />
					<ImageCropperSelection render={slot === "selection" ? custom : undefined} />
					<ImageCropperHandle position="n" render={slot === "handle" ? custom : undefined} />
				</ImageCropperViewport>
			</ImageCropper>
		</PartAttributesProvider>,
	);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	const target = container.querySelector(`[data-slot=image-cropper-${slot}]`);
	expect(target?.tagName).toBe(edit === "clear" ? "DIV" : edit === "replace" ? "ARTICLE" : "SECTION");
});

it("allows a layout to filter a direct SDK handle by component type", async () => {
	function OnlyHandle({ children }: { children: React.ReactElement }) {
		return children.type === SdkHandle ? children : null;
	}
	render(
		<ImageCropper src="/photo.png">
			<ImageCropperViewport>
				<ImageCropperImage alt="Photo" />
				<OnlyHandle>
					<SdkHandle position="n" />
				</OnlyHandle>
			</ImageCropperViewport>
		</ImageCropper>,
	);
	const image = screen.getByRole("img");
	Object.defineProperties(image, { naturalWidth: { value: 1000 }, naturalHeight: { value: 600 } });
	fireEvent.load(image);
	await act(settle);
	expect(screen.getByRole("slider", { name: "Top edge" })).toBeDefined();
});
