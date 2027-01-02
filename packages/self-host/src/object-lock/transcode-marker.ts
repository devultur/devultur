// Durable "this video's transcode completed" marker, at `{storagePrefix}__lock/{visibility}/video/{id}/
// transcode-completed` (the reserved prefix, so no route can forge or delete it). The 24 h status record can't tell
// "never completed" from "completed long ago"; this can, which is what `assertRetranscodable` needs: a video that
// never finished a transcode may retry (its partial outputs were never a finished set), one that did may not.
//
// It also says which jobs completed last, by the name of their files (transcode/run-files.ts): `{ completedAt, runs }`, the
// newest first. Before 1.19 it was only a date.

import type { JobLocation } from "../transcode/job-ticket";
import { readRawDisposal } from "../transcode/raw-retention";
import { UNNAMED_RUN } from "../transcode/run-files";
import type { WorkerEnv } from "../types";
import { sidecarKey, splitVideoStorageKey } from "./sidecar";

const MARKER_NAME = "transcode-completed";

const markerKey = (root: string, videoFolder: string) => sidecarKey(root, `${videoFolder}/${MARKER_NAME}`);

/**
 * On an authenticated `transcode.complete`: marks the video's folder. The location comes from the job's signed ticket,
 * which lives as long as the job's callbacks; a ticket from before it carried one (1.0) falls back to what the launch
 * remembered in KV (24 h).
 */
export async function markTranscodeCompleted(
	env: WorkerEnv,
	videoId: string,
	ticketLocation: JobLocation | null,
	run: string,
): Promise<CompletedRuns | null> {
	const location = ticketLocation ?? (await rememberedLocation(env, videoId));
	if (!location) return null;
	const key = markerKey(location.root, location.folder);
	const earlier = await completedRunsOf(env.MEDIA_BUCKET, key);
	// A report that arrives again doesn't put its job before the ones that completed later.
	const completed = earlier.includes(run) ? earlier : [run, ...earlier];
	const runs = completed.slice(0, KEPT_RUNS);
	await env.MEDIA_BUCKET.put(key, JSON.stringify({ completedAt: new Date().toISOString(), runs }), {
		httpMetadata: { contentType: "application/json" },
	});
	return { location, runs, supersededRuns: completed.slice(KEPT_RUNS) };
}

/** The last one, and the one before it for whoever is still watching that one. */
const KEPT_RUNS = 2;

export interface CompletedRuns {
	location: JobLocation;
	runs: string[];
	/** The ones that this one pushed out. */
	supersededRuns: string[];
}

async function completedRunsOf(bucket: R2Bucket, key: string): Promise<string[]> {
	const marker = await bucket.get(key);
	// Without one there may be files from before the marker existed.
	if (!marker) return [UNNAMED_RUN];
	try {
		const { runs } = JSON.parse(await marker.text()) as { runs?: unknown };
		if (Array.isArray(runs)) return runs.filter((run) => typeof run === "string");
	} catch {
		// A date, from before the files had the name of their job.
	}
	return [UNNAMED_RUN];
}

async function rememberedLocation(env: WorkerEnv, videoId: string): Promise<JobLocation | null> {
	const disposal = await readRawDisposal(env.MEDIA_KV, videoId);
	const raw = disposal?.storageKey ? splitVideoStorageKey(disposal.storageKey) : null;
	const folder = raw?.key.split("/").slice(0, 3).join("/");
	return raw && folder ? { root: raw.root, folder } : null;
}

/** True once a transcode of the video in `videoFolder` (virtual, `{visibility}/video/{id}`) completed. */
export async function hasCompletedTranscode(bucket: R2Bucket, root: string, videoFolder: string): Promise<boolean> {
	return (await bucket.head(markerKey(root, videoFolder))) !== null;
}

/** Deletes the marker of `videoFolder`: its video was deleted (with every output the marker vouched for). */
export async function forgetTranscodeCompleted(bucket: R2Bucket, root: string, videoFolder: string): Promise<void> {
	await bucket.delete(markerKey(root, videoFolder));
}
