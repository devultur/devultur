// The HLS files of a job carry its name (`720p_<run>_000.ts`, `720p_<run>.m3u8`), so converting a video again never writes
// over the ones that are playing: the published `playlist.m3u8` is the only one replaced, once everything else is up. The
// ones of the job before the last stay for whoever is watching, and the older ones are deleted when a job completes.
import { findLockedOriginal } from "../object-lock/guard";
import { RENDITION_LADDER } from "../transcode-ladder";
import type { WorkerEnv } from "../types";
import { JOB_TICKET_TTL_SECONDS, type JobLocation } from "./job-ticket";

const RUN_NAME_LENGTH = 12;

/** The name of a job in its files. */
export const runNameOf = (runId: string): string =>
	runId
		.toLowerCase()
		.replace(/[^a-z0-9]/g, "")
		.slice(0, RUN_NAME_LENGTH);

/** `customMetadata` of an HLS key: the job whose segments it opens. */
export const KEY_RUN_METADATA = "run";
/** The files from before they carried the name of their job. */
export const UNNAMED_RUN = "";
/** The playlist that a player opens, and the only HLS file that every job writes. */
export const PUBLISHED_PLAYLIST = "playlist.m3u8";

/** Only what a job writes: an app can keep files of its own in the same folder, like captions. */
const HLS_FILE = new RegExp(
	`/hls/(?:${RENDITION_LADDER.map(({ name }) => name).join("|")})(?:_([a-z0-9]{${RUN_NAME_LENGTH}}))?(?:_\\d+\\.ts|\\.m3u8)$`,
);

/** Which job left an HLS file. `undefined`: it isn't a file of one job, like the published playlist. */
export function runOfFile(key: string): string | undefined {
	const match = HLS_FILE.exec(key);
	return match ? (match[1] ?? UNNAMED_RUN) : undefined;
}

const hlsPrefixOf = ({ root, folder }: JobLocation) => `${root}${folder}/hls/`;

/**
 * The job whose files the published playlist names. Not always the last one that completed: a preset without HLS leaves the
 * playlist of an earlier one. `undefined` without a playlist.
 */
export async function publishedRunOf(bucket: R2Bucket, location: JobLocation): Promise<string | undefined> {
	const playlist = await bucket.get(`${hlsPrefixOf(location)}${PUBLISHED_PLAYLIST}`);
	if (!playlist) return undefined;
	const lines = (await playlist.text()).split("\n");
	return lines.map((line) => runOfFile(`/hls/${line.trim()}`)).find((run) => run !== undefined);
}

type FilesEnv = Pick<WorkerEnv, "MEDIA_BUCKET" | "KEYS_BUCKET">;
type IsStale = (run: string, object: R2Object) => boolean;
type R2ListWithMetadata = R2ListOptions & { include: Array<"customMetadata"> };

async function deleteListed(bucket: R2Bucket, prefix: string, isStale: (object: R2Object) => boolean): Promise<void> {
	let cursor: string | undefined;
	do {
		const options: R2ListWithMetadata = { prefix, cursor, include: ["customMetadata"] };
		const listing = await bucket.list(options);
		const keys = listing.objects.filter(isStale).map(({ key }) => key);
		if (keys.length > 0) await bucket.delete(keys);
		cursor = listing.truncated ? listing.cursor : undefined;
	} while (cursor);
}

/** Deletes the HLS files and keys of the jobs that `isStale` picks, unless the video is retained. */
async function deleteFiles(env: FilesEnv, location: JobLocation, isStale: IsStale): Promise<void> {
	const prefix = hlsPrefixOf(location);
	const originals = { kind: "video", rawPrefix: `${location.folder}/raw/` } as const;
	if (await findLockedOriginal(env.MEDIA_BUCKET, location.root, originals, new Date())) return;
	await deleteListed(env.MEDIA_BUCKET, prefix, (object) => {
		const run = runOfFile(object.key);
		return run !== undefined && isStale(run, object);
	});
	// After the segments: one without its key can't be played.
	if (!env.KEYS_BUCKET) return;
	await deleteListed(env.KEYS_BUCKET, prefix, (object) => {
		// `hls/{file}/{keyId}` is the key of a file of the app, encrypted at rest.
		const isHlsKey = !object.key.slice(prefix.length).includes("/");
		return isHlsKey && isStale(object.customMetadata?.[KEY_RUN_METADATA] ?? UNNAMED_RUN, object);
	});
}

export interface PublishedRuns {
	location: JobLocation;
	/** The jobs that were published, the newest first. */
	runs: string[];
}

/** The one that is published, and the one before it for whoever is still watching that one. */
const KEPT_RUNS = 2;

/**
 * Deletes the HLS files and keys that no playlist names anymore. Those of a job that was never published go once it can't
 * complete anymore: until then it may still be running, and name them at its end.
 */
export async function deleteSupersededFiles(env: FilesEnv, { location, runs }: PublishedRuns): Promise<void> {
	const keptRuns = new Set(runs.slice(0, KEPT_RUNS));
	const supersededRuns = new Set(runs.slice(KEPT_RUNS));
	// Before 1.19 browsers kept the playlist of a public video for a year: theirs may still name them.
	if (location.folder.startsWith("public/")) keptRuns.add(UNNAMED_RUN);
	const abandonedBefore = Date.now() - JOB_TICKET_TTL_SECONDS * 1000;
	await deleteFiles(
		env,
		location,
		(run, { uploaded }) => !keptRuns.has(run) && (supersededRuns.has(run) || uploaded.getTime() < abandonedBefore),
	);
}

/** Deletes the HLS files and key of a job that failed and isn't running anymore, unless it got to publish them. */
export async function deleteFailedFiles(env: FilesEnv, location: JobLocation, failedRun: string): Promise<void> {
	if ((await publishedRunOf(env.MEDIA_BUCKET, location)) === failedRun) return;
	await deleteFiles(env, location, (run) => run === failedRun);
}
