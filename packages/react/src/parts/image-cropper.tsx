"use client";

// The image cropper as parts: ui-sdk's image cropper (moving and resizing the selection, or panning and zooming the
// image under it, with the keyboard, a pinch or the wheel, turning and flipping) holds the crop, and
// `@devultur/primitives`' confirm bakes it into a file to upload. The root takes the picked `file` and shows it. Style
// the parts by `data-slot`, or with `className` and `render`.

import * as React from "react";
import {
	type ImageCropperConfirmOptions,
	type ImageCropperConfirmState,
	imageCropperConfirm,
} from "@devultur/primitives";
import {
	ImageCropper as CropperRoot,
	createImageCropperController,
	type ImageCropperController,
	type ImageCropperState,
} from "@ui-sdk/react/image-cropper";
import { type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";

type CropperRootProps = React.ComponentProps<typeof CropperRoot>;

type ImageCropperProps = Omit<CropperRootProps, "src"> & {
	/** The image to crop, like the file someone picked. The root shows it, and the confirm bakes it. */
	file?: Blob | null;
	/** The image's URL, in place of `file`. The confirm reads it as an `<img>`, so its server has to allow it (CORS). */
	src?: string;
};

type Cropping = {
	source: Blob | string | null;
	cropper: ImageCropperController;
	state: ImageCropperState;
	minWidth: number | undefined;
	shape: ImageCropperConfirmOptions["shape"];
};

const CroppingContext = React.createContext<Cropping | null>(null);

// An object URL for the file while it's shown, let go once it isn't.
function useObjectUrl(file: Blob | null | undefined): string | undefined {
	const [url, setUrl] = React.useState<string>();
	React.useEffect(() => {
		if (!file) {
			setUrl(undefined);
			return;
		}
		const objectUrl = URL.createObjectURL(file);
		setUrl(objectUrl);
		return () => URL.revokeObjectURL(objectUrl);
	}, [file]);
	return url;
}

/**
 * The root: ui-sdk's `ImageCropper`, showing `file` (or `src`), with every option of its own (`mode`, `aspectRatio`,
 * `shape`, `minWidth`, `crop`, `onCropChange`…). `minWidth` keeps the crop at least that many image pixels wide, and
 * the confirm turns down an image narrower than that.
 */
function ImageCropper({ file, src, controller, children, minWidth, shape, ...props }: ImageCropperProps) {
	const fileUrl = useObjectUrl(file);
	const [ownController] = React.useState(createImageCropperController);
	const cropper = controller ?? ownController;
	const source = file ?? src ?? null;
	const content = (state: ImageCropperState) => (
		<CroppingContext.Provider value={{ source, cropper, state, minWidth, shape }}>
			{typeof children === "function" ? children(state) : children}
		</CroppingContext.Provider>
	);
	return (
		<CropperRoot {...props} src={src ?? fileUrl} controller={cropper} minWidth={minWidth} shape={shape}>
			{content}
		</CropperRoot>
	);
}

type ImageCropperConfirmProps = Pick<
	ImageCropperConfirmOptions,
	"outputFormat" | "maxWidth" | "quality" | "onCrop" | "onReject" | "onError" | "controller"
> &
	PartProps<"button", ImageCropperConfirmState>;

/**
 * Bakes the crop into a file for `onCrop`: the image turned as its EXIF says, cut to the crop, turned, flipped and
 * capped at `maxWidth` (2048 by default), in `outputFormat` (WebP by default). A circle crop keeps its corners clear.
 * Disabled until the image loads, and busy (`data-baking`) while it bakes. Goes inside `ImageCropper`.
 */
function ImageCropperConfirm({
	outputFormat,
	maxWidth,
	quality,
	onCrop,
	onReject,
	onError,
	controller,
	children,
	...props
}: ImageCropperConfirmProps) {
	const cropping = React.useContext(CroppingContext);
	if (!cropping) throw new Error("ImageCropperConfirm must be used inside <ImageCropper>.");
	const { source, cropper, state, minWidth, shape } = cropping;
	const handle = usePrimitive(imageCropperConfirm, {
		source,
		getCrop: cropper.getCrop,
		ready: state.crop !== null && !state.loading && !state.error,
		disabled: state.disabled,
		minWidth,
		shape,
		outputFormat,
		maxWidth,
		quality,
		onCrop,
		onReject,
		onError,
		controller,
	});
	return usePart(handle, "root", {}, { ...props, children: children ?? "Crop" }, "button");
}

export {
	type BakeOutputFormat,
	createImageCropperConfirmController,
	type ImageCropperConfirmController,
	type ImageCropperConfirmState,
	type ImageCropperRejectReason,
} from "@devultur/primitives";
export {
	createImageCropperController,
	type ImageCrop,
	type ImageCropperChangeOptions,
	type ImageCropperController,
	type ImageCropperCropChangeDetails,
	type ImageCropperCropChangeReason,
	type ImageCropperCropCommitDetails,
	ImageCropperFlip,
	type ImageCropperFlipDirection,
	ImageCropperGrid,
	ImageCropperHandle,
	type ImageCropperHandlePosition,
	ImageCropperImage,
	type ImageCropperMode,
	ImageCropperRotate,
	ImageCropperSelection,
	type ImageCropperShape,
	type ImageCropperState,
	ImageCropperViewport,
	ImageCropperZoom,
	type ImageRotation,
} from "@ui-sdk/react/image-cropper";
export { ImageCropper, ImageCropperConfirm, type ImageCropperConfirmProps, type ImageCropperProps };
