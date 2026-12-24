// `optimize` in the upload routes: resolved in the POST, where the config is, and applied by the PUT to the plaintext it
// received, once checked and before it's encrypted (see image/optimize-upload.ts).
import { type ImageOptimization, MediaType, sha256Hex } from "@devultur/core";
import type { Context } from "hono";
import { type NotOptimizedReason, optimizeImage, parseOptimization, transformParamsOf } from "../image/optimize-upload";
import { isImageTransformAllowed } from "../plugin-hooks";
import type { UploadPending, UploadRequest, UploadRules, WorkerApp } from "../types";
import type { UploadTargetError } from "./upload-target";

const VALID_OPTIMIZATION = "{ format: 'webp' | 'avif', maxWidth?, maxHeight?: 1..4096, quality?: 1..100 }";

interface OptimizationRequest {
	requested: UploadRequest["optimize"];
	mediaType: MediaType;
	/** A file of the `asset/` namespace is stored as it comes: whoever uploads it checks its bytes. */
	isAsset: boolean;
	rules: UploadRules | undefined;
}

/** How this upload is stored: what it asks for, else the rule for images. Undefined: as it comes. */
export function resolveOptimization(request: OptimizationRequest): ImageOptimization | undefined | UploadTargetError {
	const { requested, mediaType, isAsset, rules } = request;
	if (mediaType !== MediaType.IMAGE || isAsset) return undefined;
	if (requested === undefined) return ruleOptimization(rules);
	if (requested === false) return undefined;
	const parsed = parseOptimization(requested);
	if (parsed) return parsed;
	return { error: `optimize must be ${VALID_OPTIMIZATION}`, code: "invalid_optimize", status: 400 };
}

/** The rule of the Worker. A wrong one (`quality: 0.8`) would ruin each image for good, so nothing is uploaded with it. */
function ruleOptimization(rules: UploadRules | undefined): ImageOptimization | undefined {
	const rule = rules?.image?.optimize;
	if (!rule) return undefined;
	const parsed = parseOptimization(rule);
	if (!parsed) throw new Error(`uploadRules.image.optimize must be ${VALID_OPTIMIZATION}, got ${JSON.stringify(rule)}`);
	return parsed;
}

interface CheckedUpload {
	key: string;
	body: ArrayBuffer;
	contentType: string;
	sha256: string;
}

export interface StoredUpload extends CheckedUpload {
	/** What the answer says of it. Absent when nobody asked to optimize it. */
	outcome?: { optimized: true; receivedSize: number } | { optimized: false; reason: NotOptimizedReason | "refused" };
}

/** What to store of an upload: optimized, if the pending says so and it can be, or as it came. */
export async function optimizeUpload(
	context: Context<WorkerApp>,
	pending: UploadPending | null,
	upload: CheckedUpload,
): Promise<StoredUpload> {
	const optimization = pending?.optimize;
	if (!optimization) return upload;
	const { key, body, contentType } = upload;
	const params = transformParamsOf(optimization);
	if (!(await isImageTransformAllowed(context, { key, params, isUpload: true }))) {
		return { ...upload, outcome: { optimized: false, reason: "refused" } };
	}
	const optimized = await optimizeImage(context.env, { body, contentType }, optimization);
	if ("reason" in optimized) return { ...upload, outcome: { optimized: false, reason: optimized.reason } };
	return {
		key,
		...optimized,
		sha256: await sha256Hex(optimized.body),
		outcome: { optimized: true, receivedSize: body.byteLength },
	};
}

const EXTENSIONS: Record<string, string> = { "image/webp": "webp", "image/avif": "avif" };

/** The name the file is downloaded with: `logo.png` stored as WebP is `logo.webp`. */
export function storedFilename(filename: string, { outcome, contentType }: StoredUpload): string {
	const extension = EXTENSIONS[contentType];
	if (!outcome?.optimized || !extension) return filename;
	return `${filename.replace(/\.[^./]+$/, "")}.${extension}`;
}
