// Job ticket: a token the Worker signs when it launches a transcode and the runner echoes on every callback (header
// `X-Devultur-Job`). It names the job the callback belongs to: the video, a run id unique per launch, the launch time
// and the plugin context of the request that launched it, where its video lives and the scope of its webhook. The
// shared callback secret only proves "a runner of this Worker"; the ticket proves "this job", so a layer mounted on the
// Worker can act on the callback without keeping anything per job.
//
// Signed with a key derived from `DELIVERY_SIGN_SECRET` (domain-separated): a ticket is never a valid viewer token, and
// the runner (it holds the callback secret, not the signing key) can neither forge nor alter one.
import { generateId } from "@devultur/core";
import { signViewerToken, verifyViewerToken } from "../helpers";
import type { PluginContext } from "../request-state";
import type { TranscodeJob } from "../route-result";

export const JOB_TICKET_HEADER = "X-Devultur-Job";
const JOB_TICKET_TYPE = "transcode-job";
const JOB_TICKET_KEY_SUFFIX = ":transcode-job-ticket";
// The job lives up to a day and its completion callback is retried after that.
export const JOB_TICKET_TTL_SECONDS = 2 * 24 * 60 * 60;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const ticketKey = (secret: string) => `${secret}${JOB_TICKET_KEY_SUFFIX}`;

/** Where the job's video lives: its storage prefix and virtual folder (`{visibility}/video/{id}`). */
export interface JobLocation {
	root: string;
	folder: string;
}

export interface JobTicketDetails {
	videoId: string;
	context?: PluginContext;
	location?: JobLocation;
	webhookScope?: string | null;
	/** R2's `version` of the original this run reads: every upload to the same key gets another one. */
	originalVersion?: string;
}

/** Signs the ticket of a new run of `videoId`. */
export async function signJobTicket(
	secret: string,
	job: JobTicketDetails,
	nowMs = Date.now(),
): Promise<{ ticket: string; run: Pick<TranscodeJob, "runId" | "startedAt"> }> {
	const runId = generateId();
	const issuedAt = Math.floor(nowMs / 1000);
	const ticket = await signViewerToken(
		{
			typ: JOB_TICKET_TYPE,
			sub: job.videoId,
			jti: runId,
			iat: issuedAt,
			exp: issuedAt + JOB_TICKET_TTL_SECONDS,
			...(job.context ? { context: job.context } : {}),
			...(job.location ? { loc: { root: job.location.root, folder: job.location.folder } } : {}),
			// `""`: launched without a webhook. Absent: a ticket signed before the claim existed.
			...(job.webhookScope !== undefined ? { wh: job.webhookScope ?? "" } : {}),
			...(job.originalVersion ? { raw: job.originalVersion } : {}),
		},
		ticketKey(secret),
	);
	return { ticket, run: { runId, startedAt: issuedAt * 1000 } };
}

/** The claims of a ticket for `videoId`, or null when it is missing, forged, expired or for another video. */
async function verifiedClaims(secret: string, ticket: string | undefined, videoId: string) {
	const claims = await verifyViewerToken(ticket, ticketKey(secret));
	return claims?.typ === JOB_TICKET_TYPE && claims.sub === videoId ? claims : null;
}

/** The job of a callback for `videoId`, or null when the ticket is missing, forged, expired or for another video. */
export async function verifyJobTicket(
	secret: string,
	ticket: string | undefined,
	videoId: string,
): Promise<TranscodeJob | null> {
	const claims = await verifiedClaims(secret, ticket, videoId);
	if (!claims) return null;
	// A ticket issued with the old context field must not become a job without an owner.
	if ("ctx" in claims && !isRecord(claims.context)) return null;
	if (typeof claims.jti !== "string" || typeof claims.iat !== "number") return null;
	return {
		runId: claims.jti,
		videoId,
		startedAt: claims.iat * 1000,
		...(isRecord(claims.context) ? { context: claims.context as PluginContext } : {}),
	};
}

/**
 * The video's location a verified ticket carries (signed at launch, so a runner can't point it at another video), or
 * null. It outlives the launch's KV records: the ticket lives as long as the job's callbacks.
 */
export async function verifyJobLocation(
	secret: string,
	ticket: string | undefined,
	videoId: string,
): Promise<JobLocation | null> {
	const claims = await verifiedClaims(secret, ticket, videoId);
	if (!isRecord(claims?.loc)) return null;
	const { root, folder } = claims.loc;
	return typeof root === "string" && typeof folder === "string" ? { root, folder } : null;
}

/**
 * The scope of the webhook of the request that launched the job, from a verified ticket: a string, null when it was
 * launched without one, or undefined when the ticket is missing, doesn't verify or predates the claim.
 */
export async function verifyJobWebhookScope(
	secret: string,
	ticket: string | undefined,
	videoId: string,
): Promise<string | null | undefined> {
	const claims = await verifiedClaims(secret, ticket, videoId);
	if (typeof claims?.wh !== "string") return undefined;
	return claims.wh || null;
}

/** The version of the original the job reads, from a verified ticket, or undefined when the ticket predates the claim. */
export async function verifyJobOriginalVersion(
	secret: string,
	ticket: string | undefined,
	videoId: string,
): Promise<string | undefined> {
	const claims = await verifiedClaims(secret, ticket, videoId);
	return typeof claims?.raw === "string" ? claims.raw : undefined;
}

/**
 * What a ticket says, without checking its signature: only for a ticket this Worker just signed, where the signing key
 * isn't at hand (the container's Durable Object).
 */
function unverifiedClaims(ticket: string | undefined): { raw?: unknown; iat?: unknown } {
	try {
		const payload = ticket?.split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/") ?? "";
		return JSON.parse(atob(payload)) ?? {};
	} catch {
		return {};
	}
}

/** The version of the original a ticket names. */
export function originalVersionOf(ticket: string | undefined): string | undefined {
	const { raw } = unverifiedClaims(ticket);
	return typeof raw === "string" ? raw : undefined;
}

/** Whether `ticket` was signed in an earlier second than `other`: its request is the older one. */
export function isOlderTicket(ticket: string | undefined, other: string | undefined): boolean {
	return Number(unverifiedClaims(ticket).iat) < Number(unverifiedClaims(other).iat);
}
