import {
	ENCRYPTED_HEADER,
	EXPIRES_AT_HEADER,
	GRANT_EXPIRES_AT_HEADER,
	GRANT_KEY_HEADER,
	GRANT_METADATA_HEADER,
	REPR_DIGEST_HEADER,
	SESSION_HEADER,
	SHA256_HEADER,
	SHA256_VERIFIED_HEADER,
} from "@devultur/core";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { collectMediaEvents } from "./media-events/emit";
import { rejectReservedLockPaths } from "./object-lock/guard";
import { lockRoute } from "./object-lock/lock-route";
import { composePlugins, type WorkerPlugin } from "./plugin";
import { PLUGIN_HOOKS_VARIABLE } from "./plugin-hooks";
import { defaultPlugins } from "./plugins";
import { assets } from "./routes/assets";
import { captions } from "./routes/captions";
import { media } from "./routes/media";
import { token } from "./routes/token";
import { transcode } from "./routes/transcode";
import { upload } from "./routes/upload";
import { webhooks } from "./routes/webhooks";
import type { WorkerApp } from "./types";

export {
	type DownloadGrantInfo,
	type DownloadGrantRecord,
	type DownloadGrantState,
	type DownloadGrantStorage,
	DownloadGrants,
} from "./download-grants";
export { DownloadLink, type DownloadLinkRecord, type DownloadLinkStorage } from "./download-link";
export { deletePrefix, hashKey, isServiceToken, storageKey, verifyViewerToken } from "./helpers";
export { imageOriginAuthorization, isImageOriginRequest, readImageOriginScope } from "./image/cloudflare";
export { type ImageTransformParams, parseTransformParams } from "./image/params";
export { isVariantKey, variantPrefix } from "./image/transform-plan";
export { ENCRYPTION_KEY_MISSING_CODE, KEYS_BUCKET_MISSING_CODE } from "./keys-bucket";
export { type MediaDeletedEventsOptions, mediaDeletedEvents } from "./media-events/deleted-events";
export {
	createWebhookConsumer,
	type DeliveryRecord,
	type DeliveryStatus,
	deliverWebhooks,
	MAX_WEBHOOK_ATTEMPTS,
	readDeliveryRecord,
	WEBHOOK_DELIVERY_PREFIX,
	WEBHOOK_RETRY_DELAYS_SECONDS,
	type WebhookConsumerOptions,
	type WebhookDelivery,
	type WebhookMessage,
} from "./media-events/delivery";
export { MAX_DIRECT_DELIVERIES, sendMediaEvents } from "./media-events/emit";
export {
	CONFIG_WEBHOOK_SCOPE,
	DEFAULT_WEBHOOK_EVENTS,
	ENV_WEBHOOK_SCOPE,
	unsafeUrlReason,
	type WebhookTargetResolver,
} from "./media-events/target";
export { type SendTestWebhookOptions, sendTestWebhook } from "./media-events/test-event";
export { LOCK_AUDIT_PREFIX, type LockAuditAction, type LockAuditRecord } from "./object-lock/audit";
export { LOCK_HOLD_HEADER, LOCK_UNTIL_HEADER } from "./object-lock/delivery";
export { RESERVED_LOCK_PREFIXES } from "./object-lock/guard";
export { HOLD_PAGE_SIZE, type HoldSkip } from "./object-lock/hold";
export { type LockLookupOptions, readObjectLock, type StoredObjectLock } from "./object-lock/lock-status";
export {
	type DeletedObject,
	deletePrefixRespectingLocks,
	type PrefixDeleteOptions,
	type PrefixDeleteResult,
	type RetainedObject,
} from "./object-lock/prefix-delete";
export type { PrefixWalkOptions } from "./object-lock/prefix-walk";
export { type RetainedSummary, retainedSummary } from "./object-lock/retained-summary";
export { LOCK_SIDECAR_PREFIX, type LockSidecar, type LockSource } from "./object-lock/sidecar";
export { LOCK_METADATA_KEY } from "./object-lock/state";
export type { ComposedPlugins, PluginMiddleware, PluginRoute, WorkerPlugin } from "./plugin";
export type {
	AllowedCredential,
	AuthorizeGrantHook,
	AuthorizeImageTransformHook,
	AuthorizeLockChangeHook,
	BeforeLinkRedeemHook,
	CredentialDecision,
	CredentialKind,
	CredentialRequest,
	GrantAccessRequest,
	GrantAction,
	ImageTransformRequest,
	IssueCredentialHook,
	LockChangeAction,
	LockChangeDecision,
	LockChangeRequest,
	OnLockAuditHook,
	OnMediaEventHook,
	OnWebhookDeliveryHook,
} from "./plugin-hooks";
export {
	type CredentialPolicyOptions,
	credentialPolicy,
	defaultPlugins,
	downloadLinks,
	isOpenRoute,
	isUploadUrl,
	staticConfig,
	WorkerAuthErrorCode,
	workerSecretAuth,
} from "./plugins";
export {
	type ContentSniffingMode,
	getRequestState,
	isAuthenticated,
	type Json,
	type PluginContext,
	type RequestAccess,
	type RequestState,
	type RequestStatePatch,
	type TranscodeConfig,
	updateRequestState,
	type WebhookConfig,
	type WorkerConfig,
} from "./request-state";
export { resourceCovers } from "./resource-claim";
export {
	type DownloadGrantEvent,
	type DownloadLinkInfo,
	getRouteResult,
	type RouteResult,
	type TranscodeJob,
} from "./route-result";
export { type AssetListEntry, MAX_ASSET_LIST_LIMIT, MAX_EXPIRED_LOOKUPS } from "./routes/assets";
export { edgeCacheTag } from "./routes/edge-cache";
export { type IdentifiedGrant, identifyDownloadGrant } from "./routes/grant-bearer";
export { servedCacheControl } from "./routes/media";
export { isObjectExpired } from "./routes/object-response";
export { MAX_UPLOAD_TOKEN_TTL_SECONDS, UPLOAD_TOKEN_TYPE, uploadGrantFromClaims } from "./routes/token-upload";
export { ObjectMeta } from "./routes/upload-integrity";
export { cancelPendingUpload, getPendingUpload, type PendingUploadInfo } from "./routes/upload-pending";
export { TOKEN_REJECTED_CODE } from "./routes/viewer-token-claims";
export { readTokenScopes } from "./token-claims";
export {
	type EncodeMetrics,
	logEncodeMetrics,
	parseEncodeMetrics,
	vcpuSecondsPerVideoMinute,
} from "./transcode/metrics";
export {
	readStoryboardKey,
	readTranscodeOutputKeys,
	readTranscodeOutputs,
	withOutputUrls,
} from "./transcode/outputs-report";
export type {
	RawStorageClass,
	UploadGrant,
	UploadImageRule,
	UploadRules,
	UploadTypeRule,
	WorkerApp,
	WorkerEnv,
	WorkerVariables,
} from "./types";
export { MaxResolution } from "./types";

export interface CreateWorkerOptions {
	/** Plugins, composed in order (see plugin.ts). Omitted: `defaultPlugins()`. */
	plugins?: WorkerPlugin[];
}

export function createWorker(options?: CreateWorkerOptions) {
	const { middleware, routes, hooks } = composePlugins(options?.plugins ?? defaultPlugins());
	const app = new Hono<WorkerApp>();

	app.use("*", logger());
	app.use(
		"*",
		cors({
			origin: "*",
			allowMethods: ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"],
			allowHeaders: ["Content-Type", "Authorization", "Range", SESSION_HEADER, SHA256_HEADER],
			exposeHeaders: [
				SHA256_HEADER,
				SHA256_VERIFIED_HEADER,
				REPR_DIGEST_HEADER,
				EXPIRES_AT_HEADER,
				ENCRYPTED_HEADER,
				GRANT_EXPIRES_AT_HEADER,
				GRANT_KEY_HEADER,
				GRANT_METADATA_HEADER,
				"Content-Range",
			],
		}),
	);
	app.use("*", async (context, next) => {
		context.set(PLUGIN_HOOKS_VARIABLE, hooks);
		await next();
	});
	app.use("*", collectMediaEvents);
	app.use("/v1/*", rejectReservedLockPaths);
	for (const handler of middleware) app.use("*", handler);

	app.get("/health", (c) => c.json({ status: "ok" }));
	// Playback metrics endpoint of @devultur/react's player: a no-op that answers 204 (a plugin can record them).
	app.post("/v1/metrics/playback", (c) => c.body(null, 204));

	app.route("/v1/webhooks", webhooks);
	app.route("/v1/upload", upload);
	app.route("/v1/media", media);
	app.route("/v1/assets", assets);
	app.route("/v1/transcode", transcode);
	app.route("/v1/captions", captions);
	app.route("/v1/token", token);
	app.route("/v1/lock", lockRoute);
	for (const route of routes) app.route(route.path, route.app);

	app.notFound((c) => c.json({ error: "Not found" }, 404));

	app.onError((err, c) => {
		console.error("Unhandled error:", err);
		return c.json({ error: "Internal server error" }, 500);
	});

	return app;
}
