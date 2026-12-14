// The button that turns an image cropper's crop into a file: ui-sdk's cropper holds the crop, and this bakes it with
// `bakeCroppedImage` and hands the file to `onCrop`, one confirm at a time. Like a ui-sdk Button's action, a Promise
// `onCrop` returns, like an upload's, keeps it pending. A crop narrower than `minWidth` image pixels is turned down,
// since baking it would mean scaling it up. An agent confirms through it too, and waits for it as for ui-sdk's own
// pending work.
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
	/**
	 * Receives the baked `File`, ready to upload. A Promise it returns, like the upload's, keeps the button busy until
	 * it settles, and a throw or a rejection fails the confirm as a failed bake does. Not called for a bake that ends
	 * after the button left the page.
	 */
	onCrop?: (file: File) => unknown;
	onReject?: (reason: ImageCropperRejectReason) => void;
	/**
	 * A confirm that failed: a bake, like an image the browser can't decode, or `onCrop`. Without it, or once the
	 * button left the page, `confirm` throws.
	 */
	onError?: (error: Error) => void;
	controller?: ImageCropperConfirmController;
}

export interface ImageCropperConfirmState {
	/** Whether it's confirming: baking, or waiting for the Promise `onCrop` returned. */
	pending: boolean;
	/** Why the last confirm failed, until the next press or the cropper gets another image. */
	error: Error | undefined;
	/** Whether it can't confirm: the cropper's image hasn't loaded, or it's disabled. */
	disabled: boolean;
}

export interface ImageCropperConfirmApi {
	/**
	 * Bakes the crop and hands the file to `onCrop`, waiting for a Promise it returns, then returns the file too. Null
	 * when there's nothing to bake yet, it's already confirming, it's disabled, the crop was turned down, the confirm
	 * failed and `onError` took it, or the cropper got another image while it baked.
	 */
	confirm: () => Promise<File | null>;
}

/** The confirm's api, as a controller holds it: undefined until the button is on the page, and once it goes. */
export type ImageCropperConfirmController = {
	/** Confirms, as a press does: the file, null when there was nothing to bake, or undefined while unmounted. */
	confirm: () => Promise<File | null> | undefined;
};

/** A handle to confirm from code, like a wizard's Next. Pass it as the button's `controller`. */
export function createImageCropperConfirmController(): ImageCropperConfirmController {
	return createController<ImageCropperConfirmController>();
}

type Context = PrimitiveContext<ImageCropperConfirmOptions, ImageCropperConfirmState, string>;

const flag = (isOn: boolean) => (isOn ? "" : undefined);
const asError = (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause)));

// The confirms that failed, as `confirm` throws them, so a press can tell them from an `onError` that threw.
const confirmFailures = /* @__PURE__ */ new WeakSet<Error>();

function createConfirmApi(context: Context): ImageCropperConfirmApi {
	const { store } = context;
	let isDestroyed = false;
	// Nothing confirms once the button is gone: an agent waiting while it's pending hears so at once.
	context.onDestroy(() => {
		if (store.get().pending) store.set({ pending: false });
		isDestroyed = true;
	});
	const settle = (patch: Partial<ImageCropperConfirmState>) => {
		if (!isDestroyed) store.set(patch);
	};

	// A confirm belongs to its image: another image drops one still running for the old one, and clears its error.
	let shownSource = context.options().source;
	let imageTurn = 0;
	context.onOptions((options) => {
		if (options.source === shownSource) return;
		shownSource = options.source;
		imageTurn += 1;
		const { pending, error } = store.get();
		if (pending || error !== undefined) store.set({ pending: false, error: undefined });
	});

	// The bake, then `onCrop`, as one piece of pending work. The callbacks are read once the bake ends, so a rerender
	// meanwhile has its say.
	const bakeAndHandOver = async (source: Blob | string, crop: CropRect) => {
		const turn = imageTurn;
		const isForAnotherImage = () => turn !== imageTurn;
		const { outputFormat, maxWidth, quality, shape } = context.options();
		store.set({ pending: true });
		try {
			const file = await bakeCroppedImage(source, crop, { outputFormat, maxWidth, quality, shape });
			if (isForAnotherImage()) return null;
			// Once the button is gone, so is whoever would take the file: only `confirm`'s caller gets it.
			if (!isDestroyed) await context.options().onCrop?.(file);
			if (!isForAnotherImage()) settle({ pending: false });
			return file;
		} catch (cause) {
			if (isForAnotherImage()) return null;
			const error = asError(cause);
			confirmFailures.add(error);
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
			const { pending, disabled, error } = store.get();
			if (pending || disabled) return null;
			// As a ui-sdk Button's press does, each one starts without the last one's error.
			if (error !== undefined) store.set({ error: undefined });
			const { source, getCrop, minWidth, onReject } = context.options();
			const crop = getCrop?.();
			if (!source || !crop) return null;
			if (minWidth !== undefined && crop.width < minWidth) {
				onReject?.("too_small");
				return null;
			}
			return bakeAndHandOver(source, crop);
		},
	};
}

// A bundler turns `process.env.NODE_ENV` into a string, so an app's production build drops the warning. With neither
// a bundler nor a `process`, reading it throws: that isn't development either.
const isDevelopment = () => {
	try {
		return process.env.NODE_ENV !== "production";
	} catch {
		return false;
	}
};

// A press has nowhere to throw to. A failed confirm stays in the button's `error` state, as a ui-sdk action's does,
// and in development the console says so. Anything else, like an `onError` that threw, goes where the page hears
// uncaught errors, as from ui-sdk's handlers.
const handlePressFailure = (error: unknown) => {
	if (error instanceof Error && confirmFailures.has(error)) {
		if (isDevelopment()) console.warn("[devultur] The image cropper's confirm failed:", error);
		return;
	}
	if (typeof reportError === "function") {
		reportError(error);
		return;
	}
	setTimeout(() => {
		throw error;
	});
};

// Pure: an app that imports something else from this package leaves the primitive out.
export const imageCropperConfirm = /* @__PURE__ */ definePrimitive({
	name: "image-cropper-confirm",
	options: {
		source: "value",
		getCrop: "value",
		disabled: "boolean",
		minWidth: "number",
		outputFormat: "string",
		maxWidth: "number",
		quality: "number",
		shape: "string",
		onCrop: "action",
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
		// A native button, busy as ui-sdk's Button is: presses do nothing while it confirms, so it says it's unavailable,
		// but not with the native attribute, which would drop focus.
		root: slot<object, ImageCropperConfirmState>({
			press: ({ api }) => {
				api.confirm().catch(handlePressFailure);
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
