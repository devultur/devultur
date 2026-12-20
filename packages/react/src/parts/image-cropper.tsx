"use client";

// The image cropper as parts: ui-sdk's image cropper (moving and resizing the selection, or panning and zooming the
// image under it, with the keyboard, a pinch or the wheel, turning and flipping) holds the crop, and
// `@devultur/primitives`' confirm bakes it into a file to upload. The root takes the picked file as its `src`. Style
// the parts by `data-slot`, or with `className` and `render`.

import * as React from "react";
import {
	type ImageCropperConfirmOptions,
	type ImageCropperConfirmState,
	imageCropperConfirm,
} from "@devultur/primitives";
import {
	type ImageCropper as CropperRoot,
	createImageCropperController,
	type ImageCropperController,
	type ImageCropperState,
} from "@ui-sdk/react/image-cropper";
import { type PartProps, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import { sameCrop, useControlledCommits } from "./controlled-crop";
import { useCropPrimitive } from "./crop-steps";

type CropperRootProps = React.ComponentProps<typeof CropperRoot>;

type ImageCropperProps = Omit<CropperRootProps, "src"> & {
	/**
	 * The image to crop: the file someone picked, or a URL, like the photo someone has now. The root shows it, and the
	 * confirm bakes what it shows. A URL is read as an `<img>`, so its server has to allow it (CORS); load the shown
	 * one the same way, with `<ImageCropperImage crossOrigin="anonymous">`, or Chromium may bake from a copy it cached
	 * without CORS.
	 */
	src?: string | Blob | null;
};

type Cropping = {
	source: Blob | string | null;
	getCrop: ImageCropperController["getCrop"];
	/** Whether the cropper has a crop: its image loaded. */
	isReady: boolean;
	isDisabled: boolean;
	minWidth: number | undefined;
	shape: ImageCropperConfirmOptions["shape"];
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
	return shownFile;
}

// Booleans, not the cropper's state: a part reading `crop` would render on every step of a drag.
function CroppingScope({ children, ...cropping }: Cropping & { children: React.ReactNode }) {
	const { source, getCrop, isReady, isDisabled, minWidth, shape } = cropping;
	const value = React.useMemo(
		() => ({ source, getCrop, isReady, isDisabled, minWidth, shape }),
		[source, getCrop, isReady, isDisabled, minWidth, shape],
	);
	return <CroppingContext.Provider value={value}>{children}</CroppingContext.Provider>;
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
	minWidth,
	shape,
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
	...props
}: ImageCropperProps) {
	const shown = useShownImage(src);
	const [ownController] = React.useState(createImageCropperController);
	const cropper = controller ?? ownController;
	const rejected = React.useRef<string | undefined>(undefined);
	const [blocked, setBlocked] = React.useState<string>();
	const requested = React.useRef<unknown>(null);
	function recordLoad(declined: boolean) {
		rejected.current = declined ? shown?.url : undefined;
		setBlocked(rejected.current);
	}
	const content = (state: ImageCropperState) => (
		<CroppingScope
			source={shown?.source ?? null}
			getCrop={cropper.getCrop}
			isReady={!!state.crop && !state.loading && !state.error && (!!crop || blocked !== shown?.url)}
			isDisabled={state.disabled}
			minWidth={minWidth}
			shape={shape}
		>
			{typeof children === "function" ? children(state) : children}
		</CroppingScope>
	);
	const { handle, writing, afterOwner } = useCropPrimitive({
		src: shown?.url,
		controller: cropper,
		minWidth,
		shape,
		crop,
		defaultCrop: shown ? defaultCrop : undefined,
		onCropChange(next, details) {
			const before = handle.instance.get();
			onCropChange?.(next, details);
			if (details.reason !== "image-load" || crop) return;
			const after = handle.instance.get();
			if (before.natural !== after.natural) return details.cancel();
			requested.current = before.natural;
			recordLoad(details.canceled && after.crop === before.crop);
		},
		onCropCommit(next, details) {
			const { natural, src } = handle.instance.get();
			if (!natural || src !== shown?.url) return;
			if (writing.current?.followups && writing.current.rendered) {
				if (writing.current.matched) return;
				if (sameCrop(writing.current.rendered, writing.current.previous)) return;
				return onCropCommit?.(writing.current.rendered, details);
			}
			if (crop && writing.current) return enqueue({ next, details, previous: writing.current.previous, source: src });
			// Core skips the proposal when two different photos share a rectangle.
			if (!crop && details.reason === "image-load" && requested.current !== natural) {
				requested.current = natural;
				let canceled = false;
				onCropChange?.(
					{ ...next },
					{
						...details,
						cancel() {
							canceled = true;
						},
						get canceled() {
							return canceled;
						},
					},
				);
				const after = handle.instance.get();
				if (after.natural !== natural || after.crop !== next) return;
				recordLoad(canceled);
			}
			if (rejected.current === src) {
				if (details.reason === "image-load" || details.reason === "aspect-ratio-change") return;
				recordLoad(false);
			}
			onCropCommit?.(next, details);
		},
		mode,
		aspectRatio,
		maxZoom,
		minHeight,
		disabled,
		debug,
	});
	const enqueue = useControlledCommits(handle.instance, writing, crop, (selection, details) =>
		afterOwner(selection, () => onCropCommit?.(selection, details)),
	);
	React.useLayoutEffect(() => {
		const { src, cropFor, natural } = handle.instance.get();
		if (!natural && cropFor !== undefined && cropFor === rejected.current && src !== cropFor) {
			handle.instance.part("root").store.set({ cropFor: undefined });
		}
	});
	return usePart(handle, "root", {}, { ...props, children: content }, "div");
}

type ConfirmNamed = Pick<
	ImageCropperConfirmOptions,
	"outputFormat" | "maxWidth" | "quality" | "onCrop" | "onReject" | "onError" | "controller"
> & {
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
		disabled: !cropping.isReady || cropping.isDisabled || Boolean(disabled),
		minWidth: cropping.minWidth,
		shape: cropping.shape,
		outputFormat,
		maxWidth,
		quality,
		onCrop,
		onReject,
		onError,
		controller,
	});
	return usePart(handle, "root", {}, { ...props, children }, "button");
}

export {
	type BakeOutputFormat,
	createImageCropperConfirmController,
	type ImageCropperConfirmApi,
	type ImageCropperConfirmController,
	type ImageCropperConfirmOptions,
	type ImageCropperConfirmState,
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
