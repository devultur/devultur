// Optimizing an image when it's uploaded (`optimize` of an upload rule or of one upload): the file is stored converted
// and scaled down, and what the client sent is thrown away. It uses the codecs of the delivery transforms, with their
// memory budget; a larger image, like most phone photos, needs the Cloudflare Images binding (`IMAGES`). An image that
// can't be optimized is stored as it came: an upload never fails for this.
import type { ImageOptimization } from "@devultur/core";
import type { WorkerEnv } from "../types";
import { isAnimatedImage, readImageDimensions } from "./dimensions";
import { inTurn } from "./encode-queue";
import type { ImageTransformParams } from "./params";
import {
	type Dimensions,
	fitsWorkerBudget,
	mimeOfFormat,
	type OutputFormat,
	outputQuality,
	parseMaxMegapixels,
	planResize,
	WORKER_DECODABLE_TYPES,
} from "./transform-plan";

const MAX_SIDE = 4096;
const MAX_QUALITY = 100;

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

type Encoder = (image: UploadedImage, dimensions: Dimensions, optimization: ImageOptimization) => Promise<ArrayBuffer>;

// The codecs (≈ 6 MB of WASM) load with `import()`, as for delivery (worker-transform.ts).
const encodeInWorker: Encoder = async ({ body, contentType }, dimensions, optimization) => {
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
	return output.body;
};

const encodeWithImages =
	(images: ImagesBinding): Encoder =>
	async ({ body }, _dimensions, optimization) => {
		const { width, height, quality } = transformParamsOf(optimization);
		const source = new Response(body).body as ReadableStream<Uint8Array>;
		const result = await images
			.input(source)
			.transform({ ...(width ? { width } : {}), ...(height ? { height } : {}), fit: "scale-down" })
			.output({ format: mimeOfFormat(optimization.format) as ImageOutputOptions["format"], quality });
		return result.response().arrayBuffer();
	};

/** Who can encode it: the Worker when it fits in its memory, Cloudflare Images when it's bound, or nobody. */
function encoderFor(env: WorkerEnv, dimensions: Dimensions, optimization: ImageOptimization): Encoder | null {
	const plan = planResize(dimensions, transformParamsOf(optimization));
	const maxMegapixels = parseMaxMegapixels(env.IMAGE_TRANSFORMS_MAX_MEGAPIXELS);
	if (fitsWorkerBudget(dimensions, maxMegapixels, plan)) return encodeInWorker;
	return env.IMAGES ? encodeWithImages(env.IMAGES) : null;
}

/** Why an image was stored as it came. */
export type NotOptimizedReason = "format" | "animated" | "too_large" | "already_optimal" | "failed";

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
	const dimensions = readImageDimensions(header, contentType);
	if (!dimensions) return { reason: "failed" };
	if (isAnimatedImage(header, contentType)) return { reason: "animated" };
	const encode = encoderFor(env, dimensions, optimization);
	if (!encode) return { reason: "too_large" };
	try {
		const optimized = {
			body: await encode(image, dimensions, optimization),
			contentType: mimeOfFormat(optimization.format),
		};
		const plan = planResize(dimensions, transformParamsOf(optimization));
		const isSameSize = plan.width === dimensions.width && plan.height === dimensions.height;
		const isWorse = optimized.contentType === contentType && isSameSize && optimized.body.byteLength >= body.byteLength;
		return isWorse ? { reason: "already_optimal" } : optimized;
	} catch (error) {
		console.error("[image-optimize] stored as it came:", error);
		return { reason: "failed" };
	}
}
