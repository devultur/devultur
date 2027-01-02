// The HLS files of a job carry its name (`720p_<run>_000.ts`, `720p_<run>.m3u8`), so converting a video again never writes
// over the ones that are playing: the published `playlist.m3u8` is the only one replaced, once everything else is up. The
// ones of the job before the last stay for whoever is watching, and the older ones are deleted when a job completes.
import { readObjectLock } from "../object-lock/lock-status";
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

const NAMED_FILE = new RegExp(`/hls/[^/_]+_([a-z0-9]{${RUN_NAME_LENGTH}})(?:_\\d+\\.ts|\\.m3u8)$`);
const UNNAMED_FILE = /\/hls\/(?:[^/_]+_\d+\.ts|(?!playlist\.)[^/_]+\.m3u8)$/;

/** Which job left an HLS file. `undefined`: it isn't a file of one job, like the published playlist. */
export function runOfFile(key: string): string | undefined {
	return NAMED_FILE.exec(key)?.[1] ?? (UNNAMED_FILE.test(key) ? UNNAMED_RUN : undefined);
}

/**
 * The jobs whose files the published playlist names. Not always the last one that completed: a preset without HLS leaves the
 * playlist of the job before it, and a report can arrive twice.
 */
async function publishedRuns(bucket: R2Bucket, prefix: string): Promise<string[]> {
	const playlist = await bucket.get(`${prefix}${PUBLISHED_PLAYLIST}`);
	const lines = playlist ? (await playlist.text()).split("\n") : [];
	return lines.map((line) => runOfFile(`/hls/${line.trim()}`)).filter((run) => run !== undefined);
}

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

export interface SupersededFiles {
	location: JobLocation;
	/** The last jobs that completed: their files stay. */
	runs: string[];
	/** The ones that completed before those. */
	supersededRuns: string[];
	/** When the job that completed was launched (epoch ms). */
	launchedAt: number;
}

/**
 * Deletes the HLS files and keys that no playlist names anymore, unless the video is retained. Those of a job that never
 * completed go once it can't complete anymore: until then it may still be running, and name them at its end.
 */
export async function deleteSupersededFiles(
	env: Pick<WorkerEnv, "MEDIA_BUCKET" | "KEYS_BUCKET">,
	{ location, runs, supersededRuns, launchedAt }: SupersededFiles,
): Promise<void> {
	const prefix = `${location.root}${location.folder}/hls/`;
	const lock = await readObjectLock({ mediaBucket: env.MEDIA_BUCKET }, `${prefix}${PUBLISHED_PLAYLIST}`);
	if (lock?.locked) return;
	const keptRuns = new Set([...runs, ...(await publishedRuns(env.MEDIA_BUCKET, prefix))]);
	// Before 1.19 browsers kept the playlist of a public video for a year: theirs may still name them.
	if (location.folder.startsWith("public/")) keptRuns.add(UNNAMED_RUN);
	const abandonedBefore = launchedAt - JOB_TICKET_TTL_SECONDS * 1000;
	const isStale = (run: string | undefined, { uploaded }: R2Object) =>
		run !== undefined && !keptRuns.has(run) && (supersededRuns.includes(run) || uploaded.getTime() < abandonedBefore);
	await deleteListed(env.MEDIA_BUCKET, prefix, (object) => isStale(runOfFile(object.key), object));
	// After the segments: one without its key can't be played.
	if (!env.KEYS_BUCKET) return;
	const runOfKey = ({ customMetadata }: R2Object) => customMetadata?.[KEY_RUN_METADATA] ?? UNNAMED_RUN;
	await deleteListed(env.KEYS_BUCKET, prefix, (object) => isStale(runOfKey(object), object));
}
