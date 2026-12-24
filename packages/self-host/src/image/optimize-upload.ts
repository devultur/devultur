// Optimizing an image when it's uploaded (`optimize` of an upload rule or of one upload): the file is stored converted
// and scaled down, and what the client sent is thrown away. It uses the codecs of the delivery transforms, with their
// memory budget; a larger image, like most phone photos, needs the Cloudflare Images binding (`IMAGES`). An image that
// can't be optimized is stored as it came: an upload never fails for this.
import type { ImageOptimization } from "@devultur/core";
import type { WorkerEnv } from "../types";
import { isAnimatedImage, readImageDimensions } from "./dimensions";
import { inTurn } from "./encode-queue";
import type { ImageTransformParams } from "./params";
import { hasOtherColorSpace, isTurnedByMetadata, shownDimensions } from "./source-traits";
import {
	AUTO_AVIF_MAX_PIXELS,
	type Dimensions,
	fitsWorkerBudget,
	formatOfMime,
	ImageTransformsMode,
	mimeOfFormat,
	type OutputFormat,
	outputQuality,
	parseMaxMegapixels,
	planResize,
	resolveTransformsMode,
	WORKER_DECODABLE_TYPES,
} from "./transform-plan";
import { MAX_SOURCE_BYTES } from "./worker-transform";

const MAX_SIDE = 4096;
const MAX_QUALITY = 100;
/** What the Images binding takes. */
const MAX_IMAGES_INPUT_BYTES = 20 * 1000 * 1000;

const isIntegerUpTo = (value: unknown, max: number) =>
	value === undefined || (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max);

/** A valid `optimize` of a request, or null. */
export function parseOptimization(value: unknown): ImageOptimization | null {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
	const { format, maxWidth, maxHeight, quality } = value as Partial<Record<keyof ImageOptimization, unknown>>;
	if (format !== "webp" && format !== "avif") return null;
	if (!isIntegerUpTo(maxWidth, MAX_SIDE) || !isIntegerUpTo(maxHeight, MAX_SIDE)) return null;
	if (!isIntegerUpTo(quality, MAX_QUALITY)) return null;
	return { format, maxWidth, maxHeight, quality } as ImageOptimization;
}

/** The same request in the terms of a delivery transform. It never enlarges. */
export function transformParamsOf({ format, maxWidth, maxHeight, quality }: ImageOptimization): ImageTransformParams {
	return {
		format,
		fit: "scale-down",
		...(maxWidth ? { width: maxWidth } : {}),
		...(maxHeight ? { height: maxHeight } : {}),
		...(quality ? { quality } : {}),
	};
}

export interface UploadedImage {
	body: ArrayBuffer;
	contentType: string;
}

interface SourceImage extends UploadedImage {
	/** As it's shown: a phone's JPEG can be stored lying down. */
	dimensions: Dimensions;
	/** The Worker's codecs would change its colors (see source-traits.ts). */
	hasOtherColorSpace: boolean;
}

type Encoder = (image: SourceImage, optimization: ImageOptimization) => Promise<UploadedImage>;

// The codecs (≈ 6 MB of WASM) load with `import()`, as for delivery (worker-transform.ts).
const encodeInWorker: Encoder = async ({ body, contentType, dimensions }, optimization) => {
	const params = transformParamsOf(optimization);
	const format: OutputFormat = optimization.format;
	const [{ prepareCodecs, transformImage }, { codecWasmModules }] = await Promise.all([
		import("./codecs"),
		import("./wasm-modules"),
	]);
	const output = await inTurn(async () => {
		await prepareCodecs(codecWasmModules, contentType, format);
		const target = { format, quality: outputQuality(params, format) };
		const headerPixels = dimensions.width * dimensions.height;
		return transformImage(body, contentType, (decoded) => planResize(decoded, params), target, headerPixels);
	});
	return { body: output.body, contentType: output.contentType };
};

const encodeWithImages =
	(images: ImagesBinding): Encoder =>
	async ({ body }, optimization) => {
		const { width, height, quality } = transformParamsOf(optimization);
		const source = new Response(body).body as ReadableStream<Uint8Array>;
		const result = await images
			.input(source)
			.transform({ ...(width ? { width } : {}), ...(height ? { height } : {}), fit: "scale-down" })
			.output({ format: mimeOfFormat(optimization.format) as ImageOutputOptions["format"], quality });
		// It answers an AVIF that is too large for it with another format: what came is what's stored, if it isn't worse.
		const output = { body: await result.response().arrayBuffer(), contentType: result.contentType() };
		const isModernFormat = ["webp", "avif"].includes(formatOfMime(output.contentType) ?? "");
		if (!isModernFormat || !readImageDimensions(new Uint8Array(output.body), output.contentType))
			throw new Error(`Cloudflare Images answered ${output.contentType}, ${output.body.byteLength} bytes`);
		return output;
	};

/** Memory of the isolate: an AVIF's encoder takes far more than a WebP's, so only a small one is made here. */
function fitsInWorker(env: WorkerEnv, { body, dimensions }: SourceImage, optimization: ImageOptimization): boolean {
	if (body.byteLength > MAX_SOURCE_BYTES) return false;
	const plan = planResize(dimensions, transformParamsOf(optimization));
	if (optimization.format === "avif" && plan.width * plan.height > AUTO_AVIF_MAX_PIXELS) return false;
	return fitsWorkerBudget(dimensions, parseMaxMegapixels(env.IMAGE_TRANSFORMS_MAX_MEGAPIXELS), plan);
}

/** Who can encode it: the Worker when it can do it well, Cloudflare Images when it's bound, or nobody. */
function encoderFor(env: WorkerEnv, image: SourceImage, optimization: ImageOptimization): Encoder | NotOptimizedReason {
	const isWorkerOff = resolveTransformsMode(env.IMAGE_TRANSFORMS) === ImageTransformsMode.CLOUDFLARE;
	const isTooLarge = !fitsInWorker(env, image, optimization);
	if (!isWorkerOff && !isTooLarge && !image.hasOtherColorSpace) return encodeInWorker;
	if (env.IMAGES && image.body.byteLength <= MAX_IMAGES_INPUT_BYTES) return encodeWithImages(env.IMAGES);
	if (isTooLarge) return "too_large";
	return image.hasOtherColorSpace ? "color_profile" : "worker_off";
}

/** Why an image was stored as it came. */
export type NotOptimizedReason =
	| "format"
	| "animated"
	/** Turned by a mark in the file that the codecs would lose. */
	| "orientation"
	| "color_profile"
	| "too_large"
	/** `IMAGE_TRANSFORMS = "cloudflare"` without the Images binding. */
	| "worker_off"
	| "already_optimal"
	| "failed";

export type OptimizedUpload = UploadedImage | { reason: NotOptimizedReason };

/** `image` converted to what `optimization` asks for, or why it stays as it is. */
export async function optimizeImage(
	env: WorkerEnv,
	image: UploadedImage,
	optimization: ImageOptimization,
): Promise<OptimizedUpload> {
	const { body, contentType } = image;
	if (!WORKER_DECODABLE_TYPES.has(contentType)) return { reason: "format" };
	const header = new Uint8Array(body);
	const storedDimensions = readImageDimensions(header, contentType);
	if (!storedDimensions) return { reason: "failed" };
	if (isAnimatedImage(header, contentType)) return { reason: "animated" };
	if (isTurnedByMetadata(header, contentType)) return { reason: "orientation" };
	const dimensions = shownDimensions(header, contentType, storedDimensions);
	const source = { ...image, dimensions, hasOtherColorSpace: await hasOtherColorSpace(header, contentType) };
	const encode = encoderFor(env, source, optimization);
	if (typeof encode === "string") return { reason: encode };
	try {
		const optimized = await encode(source, optimization);
		return isWorthIt(source, optimized, optimization) ? optimized : { reason: "already_optimal" };
	} catch (error) {
		console.error("[image-optimize] stored as it came:", error);
		return { reason: "failed" };
	}
}

// Any browser shows them, so there's no other reason to convert one that doesn't get smaller: a flat logo in PNG, say.
const UNIVERSAL_TYPES = new Set(["image/png", "image/jpeg"]);

function isWorthIt(source: SourceImage, optimized: UploadedImage, optimization: ImageOptimization): boolean {
	const { dimensions, contentType, body } = source;
	const plan = planResize(dimensions, transformParamsOf(optimization));
	const isScaledDown = plan.width !== dimensions.width || plan.height !== dimensions.height;
	const isOtherFormatNeeded = optimized.contentType !== contentType && !UNIVERSAL_TYPES.has(contentType);
	return isScaledDown || isOtherFormatNeeded || optimized.body.byteLength < body.byteLength;
}
