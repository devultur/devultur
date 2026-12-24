// Validator of how an image is stored on upload (the shape of `@devultur/core`'s `ImageOptimization`).
import { v } from "convex/values";

export const imageOptimizationValidator = v.object({
	format: v.union(v.literal("webp"), v.literal("avif")),
	maxWidth: v.optional(v.number()),
	maxHeight: v.optional(v.number()),
	quality: v.optional(v.number()),
});
