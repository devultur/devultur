// The button that turns an image cropper's crop into a file: ui-sdk's cropper holds the crop, and this bakes it with
// `bakeCroppedImage`, one bake at a time. A crop narrower than `minWidth` image pixels is turned down, since baking
// it would mean scaling it up. An agent confirms through it too, and waits for the bake as for ui-sdk's own pending
// work.
import { createController, definePrimitive, type PrimitiveContext } from "@ui-sdk/core";
import { type BakeOptions, bakeCroppedImage, type CropRect } from "./bake";

export type ImageCropperRejectReason = "too_small";

export interface ImageCropperConfirmOptions extends BakeOptions {
	/** The image the cropper shows: the file someone picked, or its URL. */
	source?: Blob | string | null;
	/** The cropper's crop now, or null until its image loads: its controller's `getCrop`. */
	getCrop?: () => CropRect | null;
	/** Whether it can't confirm, like while the cropper's image loads. */
	disabled?: boolean;
	/** The narrowest crop to bake, in image pixels; a narrower one calls `onReject("too_small")`. */
	minWidth?: number;
	/** Receives the baked `File`, ready to upload. Not called for a bake that ends after the button left the page. */
	onCrop?: (file: File) => void;
	onReject?: (reason: ImageCropperRejectReason) => void;
	/**
	 * A bake that failed, like an image the browser can't decode. Without it, or once the button left the page,
	 * `confirm` throws.
	 */
	onError?: (error: Error) => void;
	controller?: ImageCropperConfirmController;
}

export interface ImageCropperConfirmState {
	/** Whether a bake is running. */
	pending: boolean;
	/** Why the last bake failed, until the next one starts. */
	error: Error | undefined;
	/** Whether it can't confirm: the cropper's image hasn't loaded, or it's disabled. */
	disabled: boolean;
}

export interface ImageCropperConfirmApi {
	/**
	 * Bakes the crop and hands the file to `onCrop`, returning it too. Null when there's nothing to bake yet, a bake
	 * is already running, it's disabled, the crop was turned down, or the bake failed and `onError` took it.
	 */
	confirm: () => Promise<File | null>;
}

/** The confirm's api, as a controller holds it: undefined until the button is on the page, and once it goes. */
export type ImageCropperConfirmController = {
	/** Bakes the crop, as a press does: the file, null when there was nothing to bake, or undefined while unmounted. */
	confirm: () => Promise<File | null> | undefined;
};

/** A handle to confirm from code, like a wizard's Next. Pass it as the button's `controller`. */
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
	const settle = (patch: Partial<ImageCropperConfirmState>) => {
		if (!isDestroyed) store.set(patch);
	};

	// A failed bake's error belongs to its image: another image clears it.
	let errorSource = context.options().source;
	context.onOptions((options) => {
		if (options.source === errorSource) return;
		errorSource = options.source;
		if (store.get().error !== undefined) store.set({ error: undefined });
	});

	// The bake, as pending work: the callbacks are read once it ends, so a rerender meanwhile has its say.
	const bake = async (source: Blob | string, crop: CropRect) => {
		const { outputFormat, maxWidth, quality, shape } = context.options();
		store.set({ pending: true, error: undefined });
		try {
			const file = await bakeCroppedImage(source, crop, { outputFormat, maxWidth, quality, shape });
			settle({ pending: false });
			return file;
		} catch (cause) {
			const error = asError(cause);
			settle({ pending: false, error });
			const { onError } = context.options();
			// Once the button is gone, so is whoever would show it: only `confirm`'s caller hears it.
			if (!onError || isDestroyed) throw error;
			onError(error);
			return null;
		}
	};

	return {
		confirm: async () => {
			const { pending, disabled } = store.get();
			if (pending || disabled) return null;
			const { source, getCrop, minWidth, onReject } = context.options();
			const crop = getCrop?.();
			if (!source || !crop) return null;
			if (minWidth !== undefined && crop.width < minWidth) {
				onReject?.("too_small");
				return null;
			}
			const file = await bake(source, crop);
			if (file && !isDestroyed) context.options().onCrop?.(file);
			return file;
		},
	};
}

// A press has nowhere to throw to: as for ui-sdk's actions, the error stays in the button's `error` state, and the
// console says so.
const note = (error: unknown) => {
	console.error("[devultur] The crop didn't bake. The error is in the confirm's `error` state.", error);
};

// Pure: an app that imports something else from this package leaves the primitive out.
export const imageCropperConfirm = /* @__PURE__ */ definePrimitive({
	name: "image-cropper-confirm",
	options: {
		source: "value",
		getCrop: "action",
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
	// ui-sdk's agent bridge reads these by name: it hides `confirm` while `disabled`, waits while `pending`, and reports
	// `error`.
	state: (options: ImageCropperConfirmOptions): ImageCropperConfirmState => ({
		pending: false,
		error: undefined,
		disabled: options.disabled ?? false,
	}),
	sync: (options: ImageCropperConfirmOptions) => ({ disabled: options.disabled ?? false }),
	api: (context): ImageCropperConfirmApi => createConfirmApi(context),
	slots: (slot) => ({
		// A native button, busy as ui-sdk's Button is: presses do nothing while it bakes, so it says it's unavailable,
		// but not with the native attribute, which would drop focus.
		root: slot<object, ImageCropperConfirmState>({
			press: ({ api }) => {
				api.confirm().catch(note);
			},
			state: (state) => state,
			attrs: (state) => ({
				type: "button",
				disabled: flag(state.disabled),
				...(state.pending && !state.disabled && { "aria-disabled": "true" }),
				"aria-busy": state.pending ? "true" : undefined,
				"data-disabled": flag(state.disabled),
				"data-pending": flag(state.pending),
				"data-error": flag(state.error !== undefined),
			}),
		}),
	}),
	agent: { actions: ["confirm"] },
});
