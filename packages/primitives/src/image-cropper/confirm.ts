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
	/** The loaded image's dimensions before rotating. Used to validate even an externally controlled crop. */
	getImageSize?: () => { width: number; height: number } | null;
	/** Whether it can't confirm, like while the cropper's image loads. */
	disabled?: boolean;
	/**
	 * The narrowest crop to bake, in image pixels. A narrower one calls `onReject("too_small")`. An agent hears why,
	 * but the button doesn't show it as an error: the page tells the person.
	 */
	minWidth?: number;
	/**
	 * Receives the baked `File`, ready to upload. A Promise it returns, like the upload's, keeps the button busy until
	 * it settles, and a throw or a rejection fails the confirm as a failed bake does, even once the button left the page
	 * or the cropper got another image. Once another image shows, the button isn't busy for the old upload. Without
	 * `onError`, a failure the button no longer shows goes, on a press, where the page hears uncaught errors. Not called
	 * for a bake that ends after the button left or another image showed.
	 */
	onCrop?: (file: File) => unknown;
	onReject?: (reason: ImageCropperRejectReason) => void;
	/** A confirm that failed: a bake, like an image the browser can't decode, or `onCrop`. Without it, `confirm` throws. */
	onError?: (error: Error) => void;
	controller?: ImageCropperConfirmController;
}

/** What the button's `render` function, its children and state-based class names receive. */
export interface ImageCropperConfirmState {
	/** Whether it's confirming: baking, or waiting for the Promise `onCrop` returned. */
	pending: boolean;
	/**
	 * Why the last confirm failed, as `data-error` shows it: until the next press or another image. Not a crop turned
	 * down, which `onReject` lets the page tell the person.
	 */
	error: Error | undefined;
	/** Whether it can't confirm: the cropper's image hasn't loaded, or it's disabled. */
	disabled: boolean;
}

export interface ImageCropperConfirmApi {
	/**
	 * Bakes the crop and hands the file to `onCrop`, waiting for a Promise it returns, then returns the file too. Null
	 * when there's nothing to bake yet, it's already confirming, it's disabled, the crop was turned down, the confirm
	 * failed and `onError` took it, or the cropper got another image, or the button left the page, while it baked.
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

// The instance's state, which an agent reads, as a ui-sdk Button's `State` is to its `ButtonState`. `error` holds why
// the last confirm failed or was turned down until the next press, so an agent hears it even once the page shows
// another image; `errorShown` is whether the button shows it.
type ConfirmState = ImageCropperConfirmState & { errorShown: boolean };

type Context = PrimitiveContext<ImageCropperConfirmOptions, ConfirmState, string>;

const flag = (isOn: boolean) => (isOn ? "" : undefined);
const asError = (cause: unknown) => {
	if (cause instanceof Error) return cause;
	let message = "The image cropper's confirm failed.";
	try {
		message = String(cause);
	} catch {
		// A value with no way to be a string, like `Object.create(null)`: the cause still holds it.
	}
	return new Error(message, { cause });
};

// The confirms that failed, as `confirm` throws them, so a press can tell them from an `onError` that threw.
const confirmFailures = /* @__PURE__ */ new WeakSet<Error>();
const leftPage = () => new Error("The crop wasn't handed over: the button left the page first.");

// One press's confirm. Until it hands the file over, it's the button's: another image, or the button leaving the page,
// drops it. Once `onCrop` has the file, the upload is the page's, and its outcome is heard whatever happened since.
type Run = { isHandedOver: boolean; isForAnotherImage: boolean };

function createConfirmApi(context: Context): ImageCropperConfirmApi {
	const { store } = context;
	let isDestroyed = false;
	let shownRun: Run | undefined;
	let leave: (dropped: null) => void = () => {};
	const left = new Promise<null>((resolve) => {
		leave = resolve;
	});
	// A bake the button left drops, as a popup's `open()` its unmounting ends: `confirm` returns at once, and an agent
	// hears why. An upload `onCrop` started runs on, and settles the button as it ends, as a ui-sdk Button's action does.
	context.onDestroy(() => {
		isDestroyed = true;
		leave(null);
		if (!shownRun || shownRun.isHandedOver) return;
		store.set({ pending: false, error: leftPage(), errorShown: false });
	});

	// Another image drops the run shown for the old one, and stops showing its error. The error stays for an agent
	// still reading the step that ran into it, like when `onReject` or `onError` resets the picked file.
	let shownSource = context.options().source;
	context.onOptions((options) => {
		if (options.source === shownSource) return;
		shownSource = options.source;
		if (shownRun) shownRun.isForAnotherImage = true;
		shownRun = undefined;
		const { pending, errorShown } = store.get();
		if (pending || errorShown) store.set({ pending: false, errorShown: false });
	});

	// The bake, then `onCrop`, as one piece of pending work. The callbacks are read once the bake ends, so a rerender
	// meanwhile has its say.
	const bakeAndHandOver = async (source: Blob | string, crop: CropRect) => {
		const run: Run = { isHandedOver: false, isForAnotherImage: false };
		shownRun = run;
		// The pressed button can leave the page before its instance is destroyed, which an engine may put off while the
		// bake keeps it busy. It left once the pressed node is off the page and no other took its place, as a `render`
		// may swap one in; a hidden `<Activity>` keeps the node on the page, unbound.
		const pressed = context.element("root");
		const hasLeft = () =>
			isDestroyed || (pressed !== undefined && !pressed.isConnected && context.element("root") === undefined);
		const isDropped = () => !run.isHandedOver && (run.isForAnotherImage || hasLeft());
		// Settled already by another image or the instance's destroying, else here, as destroying would.
		const drop = () => {
			if (!isDestroyed && !run.isForAnotherImage) store.set({ pending: false, error: leftPage(), errorShown: false });
			return null;
		};
		// What the button shows is its own image's: a run another image took over leaves it to that one.
		const show = (patch: Partial<ConfirmState>) => {
			if (!run.isForAnotherImage) store.set(patch);
		};
		const { outputFormat, maxWidth, quality, shape } = context.options();
		store.set({ pending: true });
		try {
			const file = await Promise.race([
				bakeCroppedImage(source, crop, { outputFormat, maxWidth, quality, shape }),
				left,
			]);
			if (!file || isDropped()) return drop();
			run.isHandedOver = true;
			await context.options().onCrop?.(file);
			show({ pending: false });
			return file;
		} catch (cause) {
			if (isDropped()) return drop();
			const error = asError(cause);
			// One the button shows, a press leaves in its state; one for an image it no longer shows, or once it left the
			// page, nothing shows, so a press sends it where uncaught errors go.
			if (!run.isForAnotherImage && !isDestroyed) confirmFailures.add(error);
			show({ pending: false, error, errorShown: true });
			const { onError } = context.options();
			if (!onError) throw error;
			onError(error);
			return null;
		} finally {
			if (shownRun === run) shownRun = undefined;
		}
	};

	return {
		confirm: async () => {
			const { pending, disabled, error, errorShown } = store.get();
			if (pending || disabled) return null;
			// As a ui-sdk Button's press does, each one starts without the last one's error.
			if (error !== undefined || errorShown) store.set({ error: undefined, errorShown: false });
			const { source, getCrop, getImageSize, minWidth, onReject } = context.options();
			const crop = getCrop?.();
			if (!source || !crop) return null;
			const image = getImageSize?.();
			const isTurned = (crop.rotation ?? 0) % 180 !== 0;
			const isOutside =
				image &&
				(crop.x < 0 ||
					crop.y < 0 ||
					crop.x + crop.width > (isTurned ? image.height : image.width) ||
					crop.y + crop.height > (isTurned ? image.width : image.height));
			if (isOutside || (minWidth !== undefined && crop.width < minWidth)) {
				const rejection = new Error(
					isOutside
						? "The crop extends outside the image, so it wasn't baked."
						: `The crop is ${Math.round(crop.width)} pixels wide, narrower than minWidth (${minWidth}), so it wasn't baked.`,
				);
				store.set({ error: rejection });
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
		getImageSize: "value",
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
	state: (options: ImageCropperConfirmOptions): ConfirmState => ({
		pending: false,
		error: undefined,
		errorShown: false,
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
			state: ({ pending, disabled, error, errorShown }) => ({
				pending,
				disabled,
				error: errorShown ? error : undefined,
			}),
			attrs: (state) => ({
				type: "button",
				disabled: flag(state.disabled),
				...(state.pending && !state.disabled && { "aria-disabled": "true" }),
				"aria-busy": state.pending ? "true" : undefined,
				"data-disabled": flag(state.disabled),
				"data-pending": flag(state.pending),
				"data-error": flag(state.errorShown),
			}),
		}),
	}),
	agent: { actions: ["confirm"] },
});
