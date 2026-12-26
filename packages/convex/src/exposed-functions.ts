// The functions an app exposes from the component, defined once: `Devultur.exposeApi` registers them as they are and
// `defineDevulturFunctions` registers them behind a guard, so both always expose the same set with the same arguments.
import { extractId } from "@devultur/core";
import type {
	DefaultFunctionArgs,
	FunctionVisibility,
	GenericActionCtx,
	GenericDataModel,
	GenericMutationCtx,
	GenericQueryCtx,
	RegisteredAction,
	RegisteredMutation,
	RegisteredQuery,
} from "convex/server";
import {
	actionGeneric,
	internalActionGeneric,
	internalMutationGeneric,
	internalQueryGeneric,
	mutationGeneric,
	paginationOptsValidator,
	queryGeneric,
} from "convex/server";
import { ConvexError, type ObjectType, type PropertyValidators, v } from "convex/values";
import type { ComponentApi } from "./component/_generated/component.js";
import type { DevulturFunctionResults } from "./function-results";
import type { DevulturComponentConfig } from "./types";

export type FunctionKind = "query" | "mutation" | "action";

type ContextOf<Kind extends FunctionKind> = Kind extends "query"
	? GenericQueryCtx<GenericDataModel>
	: Kind extends "mutation"
		? GenericMutationCtx<GenericDataModel>
		: GenericActionCtx<GenericDataModel>;

/** What a guard tells the function about its caller. */
export interface CallerContext {
	/**
	 * The caller's user: the subject of `issueViewerToken`'s token, and the only `userId` the progress functions accept
	 * (another one is refused with `user_mismatch`).
	 */
	userId?: string;
	/** The caller may name any `userId` in the progress functions (an admin resetting a learner's progress). */
	canActForOthers?: boolean;
}

export interface ExposedFunction<Kind extends FunctionKind, Args extends DefaultFunctionArgs, Result> {
	kind: Kind;
	args: PropertyValidators;
	handler: (ctx: ContextOf<Kind>, args: Args, caller: CallerContext) => Promise<Result>;
}

// biome-ignore lint/suspicious/noExplicitAny: any function kind, args and result.
type AnyExposedFunction = ExposedFunction<FunctionKind, any, any>;

function exposed<Kind extends FunctionKind, Validators extends PropertyValidators, Result>(
	kind: Kind,
	args: Validators,
	handler: (ctx: ContextOf<Kind>, args: ObjectType<Validators>, caller: CallerContext) => Promise<Result>,
): ExposedFunction<Kind, ObjectType<Validators>, Result> {
	return { kind, args, handler };
}

const visibilityArg = v.optional(v.union(v.literal("public"), v.literal("private")));
const mediaTypeArg = v.optional(v.union(v.literal("video"), v.literal("image"), v.literal("file")));
const progressArgs = { userId: v.string(), videoId: v.string() };

/**
 * The progress functions' arguments with the guard's `userId`: the browser names a user, but only the guard knows who
 * is calling. Without a guard's `userId` (`exposeApi`), the browser's is kept.
 */
function progressArgsFor<Args extends { userId: string }>(args: Args, caller: CallerContext): Args {
	if (!caller.userId || caller.canActForOthers || args.userId === caller.userId) return args;
	throw new ConvexError({
		code: "user_mismatch",
		message: "This progress belongs to another user",
		status: 403,
	});
}

/** The media id of a media id or an object key (`{visibility}/{kind}/{id}/…`). */
function mediaIdOf(key: unknown): string {
	// A guard's rewrite isn't validated again: refuse a key that isn't a string instead of crashing on it.
	if (typeof key !== "string") {
		throw new ConvexError({ code: "invalid_key", message: "The media key must be a string", status: 400 });
	}
	return key.includes("/") ? extractId(key) : key;
}

export function exposedFunctions(component: ComponentApi, config?: DevulturComponentConfig) {
	// No preset → the worker applies its config's default preset, or the HLS ladder if there is none.
	const preset = config?.video?.transcodePreset;
	const locales = config?.video?.captionLocales ?? [];
	// The lock comes from the config only: a browser calling this never picks one.
	const uploadLock = config?.upload?.lock;
	const defaultVisibility = config?.upload?.visibility;
	const optimize = config?.upload?.optimize;

	return {
		// `key`: the one media the token opens, which the guard sees. The lifetime isn't the browser's to pick.
		issueViewerToken: exposed(
			"action",
			{ sessionSecret: v.optional(v.string()), key: v.optional(v.string()) },
			async (ctx, args, caller) =>
				ctx.runAction(component.public.issueViewerToken, {
					...args,
					...(caller.userId ? { userId: caller.userId } : {}),
				}),
		),

		// Visibility: the caller's (after the guard's rewrite), else `config.upload.visibility`, else the Worker's default.
		createUploadUrl: exposed(
			"action",
			{ filename: v.string(), contentType: v.string(), visibility: visibilityArg },
			async (ctx, args) => {
				const visibility = args.visibility ?? defaultVisibility;
				return ctx.runAction(component.public.createUploadUrl, {
					...args,
					...(visibility ? { visibility } : {}),
					...(uploadLock ? { lock: uploadLock } : {}),
					...(optimize !== undefined ? { optimize } : {}),
				});
			},
		),

		// Records an upload once its bytes are stored (the Worker HEADs the key): a browser can't list anything
		// that isn't in your bucket. `useDevultur().upload()` and `useMediaUpload` call it after the PUT.
		confirmUpload: exposed(
			"action",
			{
				key: v.string(),
				filename: v.optional(v.string()),
				width: v.optional(v.number()),
				height: v.optional(v.number()),
				pageCount: v.optional(v.number()),
			},
			async (ctx, args) => ctx.runAction(component.uploads.confirmUpload, args),
		),

		// Edits a record's title, alt text and tags. Your guard decides who may edit which media.
		updateMediaMeta: exposed(
			"mutation",
			{
				key: v.string(),
				title: v.optional(v.string()),
				alt: v.optional(v.string()),
				tags: v.optional(v.array(v.string())),
			},
			async (ctx, args) => ctx.runMutation(component.metadata.updateMediaMeta, { ...args, key: mediaIdOf(args.key) }),
		),

		deleteMedia: exposed("action", { key: v.string() }, async (ctx, args) =>
			ctx.runAction(component.public.deleteMediaAction, args),
		),

		deleteVideo: exposed("action", { videoId: v.string(), visibility: visibilityArg }, async (ctx, args) =>
			ctx.runAction(component.public.deleteVideo, args),
		),

		processVideo: exposed("action", { key: v.string() }, async (ctx, args) =>
			ctx.runAction(component.public.processVideo, { key: args.key, preset, locales }),
		),

		getMedia: exposed("query", { key: v.string() }, async (ctx, args) =>
			ctx.runQuery(component.public.getMediaByKey, { key: mediaIdOf(args.key) }),
		),

		// The media library, a page at a time (for `usePaginatedQuery`). It lists every record, of every user.
		listMediaPage: exposed(
			"query",
			{ type: mediaTypeArg, paginationOpts: paginationOptsValidator },
			async (ctx, args) => ctx.runQuery(component.public.listMediaPage, args),
		),

		// The media library matching a search (title and filename), a page at a time. Every user's media, like
		// `listMediaPage`; a blank search lists it newest first.
		searchMedia: exposed(
			"query",
			{ search: v.string(), type: mediaTypeArg, paginationOpts: paginationOptsValidator },
			async (ctx, args) => ctx.runQuery(component.library.searchMedia, args),
		),

		saveProgress: exposed("mutation", { ...progressArgs, position: v.number() }, async (ctx, args, caller) =>
			ctx.runMutation(component.public.saveProgress, progressArgsFor(args, caller)),
		),

		loadProgress: exposed("query", progressArgs, async (ctx, args, caller) =>
			ctx.runQuery(component.public.loadProgress, progressArgsFor(args, caller)),
		),

		markComplete: exposed("mutation", progressArgs, async (ctx, args, caller) =>
			ctx.runMutation(component.public.markComplete, progressArgsFor(args, caller)),
		),

		resetProgress: exposed("mutation", progressArgs, async (ctx, args, caller) =>
			ctx.runMutation(component.public.resetProgress, progressArgsFor(args, caller)),
		),
	};
}

export type ExposedFunctions = ReturnType<typeof exposedFunctions>;
export type ExposedFunctionName = keyof ExposedFunctions;

// The result is `DevulturFunctionResults`, not the handler's: the component's references type every result `any`.
type Registered<Fn, Visibility extends FunctionVisibility, Result> =
	Fn extends ExposedFunction<"query", infer Args, unknown>
		? RegisteredQuery<Visibility, Args, Promise<Result>>
		: Fn extends ExposedFunction<"mutation", infer Args, unknown>
			? RegisteredMutation<Visibility, Args, Promise<Result>>
			: Fn extends ExposedFunction<"action", infer Args, unknown>
				? RegisteredAction<Visibility, Args, Promise<Result>>
				: never;

/** The Convex functions registered from `ExposedFunctions`, each with its own args and result. */
export type RegisteredFunctions<Visibility extends FunctionVisibility> = {
	[Name in ExposedFunctionName]: Registered<ExposedFunctions[Name], Visibility, DevulturFunctionResults[Name]>;
};

const BUILDERS = {
	public: { query: queryGeneric, mutation: mutationGeneric, action: actionGeneric },
	internal: { query: internalQueryGeneric, mutation: internalMutationGeneric, action: internalActionGeneric },
} as const;

type RegisteredHandler = (ctx: never, args: DefaultFunctionArgs) => Promise<unknown>;

/** Registers every function with the builder of its kind and `visibility`; `wrap` returns the handler to register. */
export function registerFunctions<Visibility extends FunctionVisibility>(
	functions: ExposedFunctions,
	visibility: Visibility,
	wrap: (name: ExposedFunctionName, fn: AnyExposedFunction) => RegisteredHandler,
): RegisteredFunctions<Visibility> {
	const entries = Object.entries(functions).map(([name, fn]) => {
		const builder = BUILDERS[visibility][fn.kind] as (definition: object) => unknown;
		return [name, builder({ args: fn.args, handler: wrap(name as ExposedFunctionName, fn) })];
	});
	return Object.fromEntries(entries) as RegisteredFunctions<Visibility>;
}
