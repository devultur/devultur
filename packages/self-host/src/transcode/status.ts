// Job status derived from the script's webhooks (not the provider's): works the same for Fly, a
// container or a VPS, and distinguishes a failure from a success (a failed Fly machine also ended up `stopped`).
// Only written on transitions (queued → running → completed | failed), never on every progress tick.
import { TranscodeStatus } from "@devultur/core";
import { KV_JOB_TTL_SECONDS, KvPrefix } from "../helpers";
import type { TranscodeJob } from "../route-result";

type Run = Pick<TranscodeJob, "runId" | "startedAt">;

export interface TranscodeStatusRecord {
	status: TranscodeStatus;
	/** Job that wrote the record: re-transcoding the same video doesn't inherit the previous job's status. */
	jobRef: string;
	runner?: string;
	/** Of a `completed` job, in seconds. In this record, so whoever sees that the job ended sees it too. */
	duration?: number;
	error?: string;
	reason?: string;
	retriable?: boolean;
	/** The run launched last among the ones that completed. A relaunch keeps it. */
	completedRun?: Run;
	/** The last end a run reported, and when: the runner repeats the report when it gets no answer. A relaunch keeps it. */
	lastEnd?: { runId: string; status: TranscodeStatus; at: number };
	/** The run this status is of: the one launched last. Missing in a record written before the field existed. */
	run?: Run;
	updatedAt: number;
}

type StatusChange = Omit<TranscodeStatusRecord, "jobRef" | "runner" | "completedRun" | "lastEnd" | "run" | "updatedAt">;

const statusKey = (videoId: string) => `${KvPrefix.TRANSCODE_STATUS}:${videoId}`;

/** Transition triggered by a script event, or null if the status doesn't change (intermediate progress). */
export function statusChangeFor(event: Record<string, unknown>): StatusChange | null {
	switch (event.event) {
		case "transcode.started":
			return { status: TranscodeStatus.RUNNING };
		case "transcode.progress":
			// The first heartbeat (before downloading the input) is the signal that "the runner started".
			return event.phase === "downloading" ? { status: TranscodeStatus.RUNNING } : null;
		case "transcode.complete":
			return {
				status: TranscodeStatus.COMPLETED,
				...(typeof event.duration === "number" ? { duration: event.duration } : {}),
			};
		case "transcode.failed":
			return {
				status: TranscodeStatus.FAILED,
				...(typeof event.error === "string" ? { error: event.error } : {}),
				...(typeof event.reason === "string" ? { reason: event.reason } : {}),
				...(typeof event.retriable === "boolean" ? { retriable: event.retriable } : {}),
			};
		default:
			return null;
	}
}

export async function readStatus(kv: KVNamespace, videoId: string): Promise<TranscodeStatusRecord | null> {
	return kv.get<TranscodeStatusRecord>(statusKey(videoId), "json");
}

/** On launch: `queued` tied to this job and run. */
export async function writeQueuedStatus(
	kv: KVNamespace,
	videoId: string,
	job: { jobRef: string; runner: string; run: Run },
): Promise<void> {
	const current = await readStatus(kv, videoId);
	// The run was faster than this write and already reported something, or a later one was.
	if (current?.run && (current.run.runId === job.run.runId || current.run.startedAt > job.run.startedAt)) return;
	const { completedRun, lastEnd } = current ?? {};
	const record: TranscodeStatusRecord = {
		status: TranscodeStatus.QUEUED,
		...job,
		...(completedRun ? { completedRun } : {}),
		...(lastEnd ? { lastEnd } : {}),
		updatedAt: Date.now(),
	};
	await kv.put(statusKey(videoId), JSON.stringify(record), { expirationTtl: KV_JOB_TTL_SECONDS });
}

/**
 * Whether this failure says nothing new: it's the late crash notice of a run that did complete, or of one launched before
 * it. The app would take it for the state of the video now. A run launched later (another preset, a replaced original) is
 * news, even if the first one completed in the meantime.
 */
export async function isLateFailure(
	kv: KVNamespace,
	event: Record<string, unknown>,
	job: TranscodeJob,
): Promise<boolean> {
	if (event.event !== "transcode.failed") return false;
	const completedRun = (await readStatus(kv, job.videoId))?.completedRun;
	if (!completedRun) return false;
	return job.runId === completedRun.runId || job.startedAt < completedRun.startedAt;
}

/**
 * Applies a webhook's transition, keeping the job. No-op without a prior record (stale job). For an end, returns when the
 * run first reported it: a repeated report is the same event, and must not look newer than what came after the first.
 */
export async function applyStatusEvent(
	kv: KVNamespace,
	event: Record<string, unknown>,
	{ videoId, runId, startedAt }: TranscodeJob,
): Promise<Date | undefined> {
	const change = statusChangeFor(event);
	if (!change) return;

	const current = await readStatus(kv, videoId);
	if (!current) return;
	const isEnd = change.status === TranscodeStatus.COMPLETED || change.status === TranscodeStatus.FAILED;
	const isRepeated = current.lastEnd?.runId === runId && current.lastEnd.status === change.status;
	const lastEnd = isEnd && !isRepeated ? { runId, status: change.status, at: Date.now() } : current.lastEnd;
	const endedAt = isEnd && lastEnd ? new Date(lastEnd.at) : undefined;
	// A late `failed` (e.g. the container-crash notice) doesn't clobber a `completed`. Another `completed` does: it's
	// from a later transcode of the same video, and its duration is the one that counts. So does whatever a later run says:
	// KV may still answer the record of the one before.
	const recorded = current.run ?? current.completedRun;
	const isLaterRun = recorded !== undefined && startedAt > recorded.startedAt;
	if (!isLaterRun && current.status === TranscodeStatus.COMPLETED && change.status !== TranscodeStatus.COMPLETED)
		return endedAt;

	const isLastCompleted =
		change.status === TranscodeStatus.COMPLETED && startedAt >= (current.completedRun?.startedAt ?? 0);
	const completedRun = isLastCompleted ? { runId, startedAt } : current.completedRun;
	// Of a run launched before the current one, only that it completed is news. By launch time and not by id: KV may still
	// return the record of the run before, and the current one's end must count.
	const isEarlierRun = startedAt < (current.run?.startedAt ?? 0);
	if (isEarlierRun && !isLastCompleted) return endedAt;
	const { jobRef, runner } = current;
	const record: TranscodeStatusRecord = {
		...(isEarlierRun ? current : { jobRef, ...(runner ? { runner } : {}), ...change, run: { runId, startedAt } }),
		...(completedRun ? { completedRun } : {}),
		...(lastEnd ? { lastEnd } : {}),
		updatedAt: Date.now(),
	};
	await kv.put(statusKey(videoId), JSON.stringify(record), { expirationTtl: KV_JOB_TTL_SECONDS });
	return endedAt;
}
