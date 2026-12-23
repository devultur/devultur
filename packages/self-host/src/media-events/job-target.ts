// The webhook of a transcode job: the runner's callbacks carry no scope of their own, yet `original-deleted` and the
// opted-in `transcode.*` events must reach the endpoint of whoever launched the job. The launch signs the scope into
// the job ticket, which the runner echoes on every callback; the URL and secrets are resolved when a callback arrives.
// Nothing is kept per video, so another job of the same video id can't redirect them, and no callback depends on a KV
// write reaching its location in time.
import { verifyJobWebhookScope } from "../transcode/job-ticket";
import type { WorkerEnv } from "../types";
import { type WebhookTarget, type WebhookTargetResolver, webhookTargetOfScope } from "./target";

// TODO(remove in the release after the one that ships this): Workers up to 1.7.0 kept the scope in KV per video, not
// in the ticket. A job they launched (it lives up to a day) still finds it here.
const LEGACY_JOB_TARGET_PREFIX = "webhook-target:";

/** A callback of a job: its video and the ticket the runner echoed, already verified for that video. */
export interface JobCallback {
	videoId: string;
	ticket: string | undefined;
}

async function legacyJobScope(env: WorkerEnv, videoId: string): Promise<string | undefined> {
	const stored = await env.MEDIA_KV.get<{ scope?: unknown }>(`${LEGACY_JOB_TARGET_PREFIX}${videoId}`, "json");
	return typeof stored?.scope === "string" ? stored.scope : undefined;
}

/**
 * The webhook of the scope that launched the job, resolved now: null when it was launched without one or its scope no
 * longer resolves (then nothing is sent), undefined when the callback names none (a ticket from before the scope was
 * signed into it, and no legacy record): then the callback's own scope decides.
 */
export async function readJobTarget(
	env: WorkerEnv,
	callback: JobCallback,
	resolvers: readonly WebhookTargetResolver[],
): Promise<WebhookTarget | null | undefined> {
	const signed = await verifyJobWebhookScope(env.DELIVERY_SIGN_SECRET, callback.ticket, callback.videoId);
	if (signed === null) return null;
	const scope = signed ?? (await legacyJobScope(env, callback.videoId));
	if (scope === undefined) return undefined;
	return webhookTargetOfScope(env, scope, resolvers);
}
