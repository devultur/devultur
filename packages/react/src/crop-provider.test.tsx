// @vitest-environment jsdom

import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { imageCropper } from "@ui-sdk/core/image-cropper";
import { PartAttributesProvider } from "@ui-sdk/react/primitive";
import { afterEach, expect, it } from "vitest";
import { ImageCropper, ImageCropperHandle, ImageCropperImage, ImageCropperViewport } from "./parts/image-cropper";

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
