// The button that turns an image cropper's crop into a file: ui-sdk's cropper holds the crop, and this bakes it with
// `bakeCroppedImage`, one bake at a time. A crop narrower than `minWidth` image pixels is turned down, since baking
// it would mean scaling it up. An agent confirms through it too.
import { createController, definePrimitive, type PrimitiveContext } from "@ui-sdk/core";
import { type BakeOptions, bakeCroppedImage, type CropRect } from "./bake";

export type ImageCropperRejectReason = "too_small";

export interface ImageCropperConfirmOptions extends BakeOptions {
	/** The image the cropper shows: the file someone picked, or its URL. */
	source?: Blob | string | null;
	/** The cropper's crop now, or null until its image loads: its controller's `getCrop`. */
	getCrop?: () => CropRect | null;
	/** Whether the cropper has a crop: its image loaded. */
	ready?: boolean;
	disabled?: boolean;
	/** The narrowest crop to bake, in image pixels; a narrower one calls `onReject("too_small")`. */
	minWidth?: number;
	/** Receives the baked `File`, ready to upload. */
	onCrop?: (file: File) => void;
	onReject?: (reason: ImageCropperRejectReason) => void;
	/** A bake that failed, like an image the browser can't decode. Without it, `confirm` throws. */
	onError?: (error: Error) => void;
	controller?: ImageCropperConfirmController;
}

export interface ImageCropperConfirmState {
	isBaking: boolean;
	isReady: boolean;
	disabled: boolean;
}

export interface ImageCropperConfirmApi {
	/**
	 * Bakes the crop and hands the file to `onCrop`, returning it too. Null when there's nothing to bake yet, a bake
	 * is already running, the cropper is disabled, or the crop was turned down.
	 */
	confirm: () => Promise<File | null>;
}

export type ImageCropperConfirmController = ImageCropperConfirmApi;

/** A handle to confirm from outside the button, like a dialog's own Save. Pass it as the button's `controller`. */
export function createImageCropperConfirmController(): ImageCropperConfirmController {
	return createController<ImageCropperConfirmController>();
}

type Context = PrimitiveContext<ImageCropperConfirmOptions, ImageCropperConfirmState, string>;

const flag = (isOn: boolean) => (isOn ? "" : undefined);
const asError = (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause)));

function createConfirmApi(context: Context): ImageCropperConfirmApi {
	const { store } = context;
	let isDestroyed = false;
	context.onDestroy(() => {
		isDestroyed = true;
	});

	const bake = async (source: Blob | string, crop: CropRect) => {
		const { outputFormat, maxWidth, quality, shape, onCrop } = context.options();
		store.set({ isBaking: true });
		try {
			const file = await bakeCroppedImage(source, crop, { outputFormat, maxWidth, quality, shape });
			onCrop?.(file);
			return file;
		} finally {
			if (!isDestroyed) store.set({ isBaking: false });
		}
	};

	return {
		confirm: async () => {
			const { isBaking, isReady, disabled } = store.get();
			if (isBaking || !isReady || disabled) return null;
			const { source, getCrop, minWidth, onReject, onError } = context.options();
			const crop = getCrop?.();
			if (!source || !crop) return null;
			if (minWidth !== undefined && crop.width < minWidth) {
				onReject?.("too_small");
				return null;
			}
			try {
				return await bake(source, crop);
			} catch (cause) {
				if (!onError) throw cause;
				onError(asError(cause));
				return null;
			}
		},
	};
}

// A press has nowhere to throw to: an error with no `onError` goes where the page reports uncaught ones.
const report = (error: unknown) => {
	if (typeof reportError === "function") reportError(error);
	else console.error(error);
};

// Pure: an app that imports something else from this package leaves the primitive out.
export const imageCropperConfirm = /* @__PURE__ */ definePrimitive({
	name: "image-cropper-confirm",
	options: {
		source: "value",
		getCrop: "action",
		ready: "boolean",
		disabled: "boolean",
		minWidth: "number",
		outputFormat: "string",
		maxWidth: "number",
		quality: "number",
		shape: "string",
		onCrop: "callback",
		onReject: "callback",
		onError: "callback",
		controller: "value",
	},
	// What an agent's snapshot shows: whether there's a crop to confirm, and a bake running.
	controlled: ["isReady", "isBaking"],
	state: (options: ImageCropperConfirmOptions): ImageCropperConfirmState => ({
		isBaking: false,
		isReady: options.ready ?? false,
		disabled: options.disabled ?? false,
	}),
	sync: (options: ImageCropperConfirmOptions) => ({
		isReady: options.ready ?? false,
		disabled: options.disabled ?? false,
	}),
	api: (context): ImageCropperConfirmApi => createConfirmApi(context),
	slots: (slot) => ({
		// A native button. Busy, it stays focusable and says so, rather than dropping focus to the page.
		root: slot<object, ImageCropperConfirmState>({
			press: ({ api }) => {
				api.confirm().catch(report);
			},
			state: (state) => state,
			attrs: (state) => ({
				type: "button",
				disabled: flag(!state.isReady || state.disabled),
				"aria-disabled": state.isBaking ? "true" : undefined,
				"data-baking": flag(state.isBaking),
			}),
		}),
	}),
	agent: { actions: ["confirm"] },
});
