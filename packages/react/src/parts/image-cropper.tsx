"use client";

// The image cropper as parts: ui-sdk's image cropper (moving and resizing the selection, or panning and zooming the
// image under it, with the keyboard, a pinch or the wheel, turning and flipping) holds the crop, and
// `@devultur/primitives`' confirm bakes it into a file to upload. The root takes the picked file as its `src`. Style
// the parts by `data-slot`, or with `className` and `render`.

import * as React from "react";
import {
	defaultImageCropperLabels,
	type ImageCropperConfirmOptions,
	type ImageCropperConfirmState,
	type ImageCropperLabels,
	imageCropperConfirm,
} from "@devultur/primitives";
import {
	type ImageCropper as CropperRoot,
	createImageCropperController,
	type ImageCropperController,
	ImageCropperGrid,
	ImageCropperHandle,
	ImageCropperImage,
	ImageCropperSelection,
	type ImageCropperState,
	ImageCropperViewport,
	ImageCropperZoom,
} from "@ui-sdk/react/image-cropper";
import { type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import { useBoundedCropper } from "./crop-bounds";

type CropperRootProps = React.ComponentProps<typeof CropperRoot>;

type ConfirmDefaults = Pick<
	ImageCropperConfirmOptions,
	"outputFormat" | "maxWidth" | "quality" | "onCrop" | "onReject" | "onError"
>;

type ImageCropperProps = Omit<CropperRootProps, "src" | keyof ConfirmDefaults> &
	ConfirmDefaults & {
		/**
		 * The image to crop: the file someone picked, or a URL, like the photo someone has now. The root shows it, and the
		 * confirm bakes what it shows. A URL is read as an `<img>`, so its server has to allow it (CORS); load the shown
		 * one the same way, with `<ImageCropperImage crossOrigin="anonymous">`, or Chromium may bake from a copy it cached
		 * without CORS.
		 */
		src?: string | Blob | null;
		/** Text of the built-in layout. Custom children replace that layout. */
		labels?: Partial<ImageCropperLabels>;
	};

type Cropping = {
	source: Blob | string | null;
	getCrop: ImageCropperController["getCrop"];
	getImageSize: ImageCropperConfirmOptions["getImageSize"];
	/** Whether the cropper has a crop: its image loaded. */
	isReady: boolean;
	isDisabled: boolean;
	minWidth: number | undefined;
	shape: ImageCropperConfirmOptions["shape"];
	defaults: ConfirmDefaults;
};

const CroppingContext = React.createContext<Cropping | null>(null);

// The image shown, with the URL it's shown from: a file's object URL, let go once it isn't shown. The two change
// together, so what's baked is always what's shown.
function useShownImage(src: string | Blob | null | undefined): { source: Blob | string; url: string } | null {
	const [shownFile, setShownFile] = React.useState<{ source: Blob; url: string } | null>(null);
	React.useEffect(() => {
		if (!(src instanceof Blob)) {
			setShownFile(null);
			return;
		}
		const url = URL.createObjectURL(src);
		setShownFile({ source: src, url });
		return () => URL.revokeObjectURL(url);
	}, [src]);
	if (typeof src === "string") return { source: src, url: src };
	return shownFile?.source === src ? shownFile : null;
}

// Booleans, not the cropper's state: a part reading `crop` would render on every step of a drag.
function CroppingScope({ children, ...cropping }: Cropping & { children: React.ReactNode }) {
	const { source, getCrop, getImageSize, isReady, isDisabled, minWidth, shape, defaults } = cropping;
	const value = React.useMemo(
		() => ({ source, getCrop, getImageSize, isReady, isDisabled, minWidth, shape, defaults }),
		[source, getCrop, getImageSize, isReady, isDisabled, minWidth, shape, defaults],
	);
	return <CroppingContext.Provider value={value}>{children}</CroppingContext.Provider>;
}

const handles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

function defaultLayout(state: ImageCropperState, labels: ImageCropperLabels) {
	const crop = labels.describeCrop ? state.crop : null;
	const size = crop ? labels.describeCrop?.(crop, "handle") : undefined;
	return (
		<>
			<ImageCropperViewport>
				<ImageCropperImage alt={labels.image} crossOrigin="anonymous" />
				<ImageCropperSelection
					aria-label={labels.selection}
					aria-roledescription={labels.selectionRole}
					aria-valuetext={crop ? labels.describeCrop?.(crop, "selection") : undefined}
				>
					<ImageCropperGrid />
				</ImageCropperSelection>
				{state.mode === "box" &&
					handles.map((position) => (
						<ImageCropperHandle
							key={position}
							position={position}
							aria-label={labels.handles[position]}
							aria-roledescription={labels.handleRole}
							aria-valuetext={size}
						/>
					))}
			</ImageCropperViewport>
			{state.mode === "frame" && <ImageCropperZoom aria-label={labels.zoom} />}
			<ImageCropperConfirm>{({ pending }) => (pending ? labels.processing : labels.confirm)}</ImageCropperConfirm>
		</>
	);
}

/**
 * The root: ui-sdk's `ImageCropper`, showing `src`, a file or a URL, with every option of its own (`mode`,
 * `aspectRatio`, `shape`, `minWidth`, `crop`, `onCropChange`…). `minWidth` keeps the crop at least that many image
 * pixels wide, and the confirm turns down an image narrower than that.
 */
function ImageCropper({
	src,
	controller,
	children,
	crop,
	defaultCrop,
	onCropChange,
	onCropCommit,
	mode,
	aspectRatio,
	maxZoom,
	minHeight,
	disabled,
	debug,
	minWidth,
	shape,
	labels,
	outputFormat,
	maxWidth,
	quality,
	onCrop,
	onReject,
	onError,
	...props
}: ImageCropperProps) {
	const shown = useShownImage(src);
	const [ownController] = React.useState(createImageCropperController);
	const cropper = controller ?? ownController;
	const text = { ...defaultImageCropperLabels, ...labels };
	const defaults = React.useMemo(
		() => ({ outputFormat, maxWidth, quality, onCrop, onReject, onError }),
		[outputFormat, maxWidth, quality, onCrop, onReject, onError],
	);
	const { handle, getImageSize, hasSelection } = useBoundedCropper({
		src: shown?.url,
		controller: cropper,
		crop,
		// A File's URL arrives after mount. Associate its initial selection with that URL.
		defaultCrop: shown ? defaultCrop : undefined,
		onCropChange,
		onCropCommit,
		mode,
		aspectRatio,
		maxZoom,
		minWidth,
		minHeight,
		shape,
		disabled,
		debug,
	});
	const content = (state: ImageCropperState) => (
		<CroppingScope
			source={shown?.source ?? null}
			getCrop={cropper.getCrop}
			getImageSize={getImageSize}
			isReady={hasSelection && !state.loading && !state.error}
			isDisabled={state.disabled}
			minWidth={minWidth}
			shape={shape}
			defaults={defaults}
		>
			{typeof children === "function" ? children(state) : (children ?? defaultLayout(state, text))}
		</CroppingScope>
	);
	return usePart(
		handle,
		"root",
		{},
		{
			"aria-label": children == null ? text.image : undefined,
			...props,
			children: content,
		},
		"div",
	);
}

type ConfirmNamed = ConfirmDefaults &
	Pick<ImageCropperConfirmOptions, "controller"> & {
		disabled?: boolean;
		/** What the button says, like "Save photo": there's no default, as for ui-sdk's Rotate and Flip. */
		children: PartProps<"button", ImageCropperConfirmState>["children"];
	};

// No `type`: it's always a plain button, unlike ui-sdk's Button, which takes one.
type ImageCropperConfirmProps = ConfirmNamed &
	Omit<PartProps<"button", ImageCropperConfirmState>, keyof ConfirmNamed | "type">;

/**
 * Bakes the crop into a file for `onCrop`: the image turned as its EXIF says, cut to the crop, turned, flipped and
 * capped at `maxWidth` (2048 by default), in `outputFormat` (WebP by default). A circle crop keeps its corners clear.
 * Disabled until the image loads, and busy (`data-pending`, `aria-busy`) while it bakes and while a Promise `onCrop`
 * returns, like an upload's, runs. Goes inside this package's `ImageCropper`, not ui-sdk's.
 */
function ImageCropperConfirm({
	outputFormat,
	maxWidth,
	quality,
	onCrop,
	onReject,
	onError,
	controller,
	disabled,
	children,
	...props
}: ImageCropperConfirmProps) {
	const cropping = React.useContext(CroppingContext);
	if (!cropping) {
		throw new Error("ImageCropperConfirm must be used inside <ImageCropper> from @devultur/react/image-cropper.");
	}
	const handle = usePrimitive(imageCropperConfirm, {
		source: cropping.source,
		getCrop: cropping.getCrop,
		getImageSize: cropping.getImageSize,
		disabled: !cropping.isReady || cropping.isDisabled || Boolean(disabled),
		minWidth: cropping.minWidth,
		shape: cropping.shape,
		outputFormat: outputFormat ?? cropping.defaults.outputFormat,
		maxWidth: maxWidth ?? cropping.defaults.maxWidth,
		quality: quality ?? cropping.defaults.quality,
		onCrop: onCrop ?? cropping.defaults.onCrop,
		onReject: onReject ?? cropping.defaults.onReject,
		onError: onError ?? cropping.defaults.onError,
		controller,
	});
	return usePart(handle, "root", {}, { ...props, children }, "button");
}

export {
	type BakeOutputFormat,
	createImageCropperConfirmController,
	defaultImageCropperLabels,
	type ImageCropperConfirmApi,
	type ImageCropperConfirmController,
	type ImageCropperConfirmOptions,
	type ImageCropperConfirmState,
	type ImageCropperLabels,
	type ImageCropperRejectReason,
} from "@devultur/primitives";
export {
	createImageCropperController,
	type ImageCrop,
	type ImageCropperApi,
	type ImageCropperChangeOptions,
	type ImageCropperController,
	type ImageCropperCropChangeDetails,
	type ImageCropperCropChangeReason,
	type ImageCropperCropCommitDetails,
	ImageCropperFlip,
	type ImageCropperFlipDirection,
	type ImageCropperFlipProps,
	ImageCropperGrid,
	ImageCropperHandle,
	type ImageCropperHandlePosition,
	type ImageCropperHandleProps,
	type ImageCropperHandleState,
	ImageCropperImage,
	type ImageCropperMode,
	type ImageCropperOptions,
	type ImageCropperPrimitive,
	ImageCropperRotate,
	ImageCropperSelection,
	type ImageCropperShape,
	type ImageCropperState,
	ImageCropperViewport,
	ImageCropperZoom,
	type ImageRotation,
} from "@ui-sdk/react/image-cropper";
export { ImageCropper, ImageCropperConfirm, type ImageCropperConfirmProps, type ImageCropperProps };
