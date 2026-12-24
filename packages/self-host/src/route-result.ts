// Route result: what a route did that the request alone does not say, for plugin middleware that runs after
// `await next()` (usage logs, cache purges, notifications). Set by the routes, read with `getRouteResult`.
import type { Context } from "hono";
import type { DownloadGrantInfo } from "./download-grants";
import type { BodyOutcome } from "./media-events/settled-body";
import type { PluginContext } from "./request-state";

/** A download link as the Worker hands it to plugins. */
export interface DownloadLinkInfo {
	/** Storage prefix the link was issued under. */
	storagePrefix: string;
	/** Key of the file (`{visibility}/…`), relative to the storage prefix. */
	key: string;
	/** Plugin context of the request that issued the link, as it was stored. */
	context?: PluginContext;
}

/** The transcode job a runner callback belongs to (from the job ticket the Worker signed at launch). */
export interface TranscodeJob {
	/** Unique per launch: a re-encode of the same video is another run. */
	runId: string;
	videoId: string;
	/** Launch time (epoch ms, second precision). */
	startedAt: number;
	/** Plugin context of the request that launched the job, as it was. */
	context?: PluginContext;
}

/** A download grant as the Worker hands it to plugins, with its public id (`dgr_…`). */
export interface DownloadGrantEvent {
	publicId: string;
	grant: DownloadGrantInfo;
}

export interface RouteResult {
	/** `POST /v1/token/grant` issued this grant. */
	issuedGrant?: DownloadGrantEvent;
	/** The grant was revoked: by its bearer (`DELETE /v1/grant`, or with its file) or by the owner (by public id). */
	revokedGrant?: DownloadGrantEvent & { by: "bearer" | "owner" };
	/** `DELETE /v1/grant/file` deleted this file (its key, relative to the storage prefix). */
	grantDeletedKey?: string;
	/** `GET /v1/download/{id}` redeemed this link (one use spent). */
	redeemedLink?: DownloadLinkInfo;
	/**
	 * `GET /v1/download/{id}` gave no file, for this link. Not set for a used or expired link, except the time it reports
	 * it (`download.rejected`).
	 */
	refusedLink?: DownloadLinkInfo;
	/**
	 * What went out of the redeemed link's file, when the client is done with it. Only for a link that reports its
	 * downloads (`download.*` events): the Worker counts the bytes then, so nobody else has to.
	 */
	deliveredLink?: Promise<BodyOutcome>;
	/** `transcode.complete` deleted the video's original (`config.transcode.deleteOriginalOnSuccess`). */
	originalDeleted?: boolean;
	/** `transcode.complete` was asked to delete the original but kept it: it's locked (retention or hold). */
	originalRetained?: boolean;
	/** The transcode callback carried a valid job ticket: the job it belongs to. */
	transcodeJob?: TranscodeJob;
}

/** Context variable that holds the result. Internal. */
export const ROUTE_RESULT_VARIABLE = "routeResult";

// biome-ignore lint/suspicious/noExplicitAny: any app that mounts the Worker (its own bindings and variables)
type AnyContext = Context<any>;

export function getRouteResult(context: AnyContext): RouteResult {
	return (context.get(ROUTE_RESULT_VARIABLE) as RouteResult | undefined) ?? {};
}

export function addRouteResult(context: AnyContext, result: RouteResult): void {
	context.set(ROUTE_RESULT_VARIABLE, { ...getRouteResult(context), ...result });
}
