// Validators of the events of a download link (`download.*` from `@devultur/core`), and the copy of an event with only the
// fields they declare: Convex validates arguments strictly, and a field a newer Worker adds must not turn a valid event
// into a rejected one.
import type { DownloadEvent } from "@devultur/core";
import { type Infer, v } from "convex/values";

const envelopeFields = {
	id: v.string(),
	occurredAt: v.string(),
	apiVersion: v.literal(1),
};

const downloadFields = {
	key: v.string(),
	mediaId: v.string(),
	kind: v.union(v.literal("image"), v.literal("video"), v.literal("file"), v.literal("asset")),
	visibility: v.union(v.literal("public"), v.literal("private")),
	link: v.object({
		id: v.string(),
		maxUses: v.number(),
		metadata: v.optional(v.record(v.string(), v.string())),
		grantId: v.optional(v.string()),
	}),
};

const startedFields = {
	...downloadFields,
	use: v.number(),
	size: v.number(),
	range: v.optional(v.object({ start: v.number(), end: v.number() })),
};

/** `args: { event: downloadEventValidator }` of your `onDownload` mutation. */
export const downloadEventValidator = v.union(
	v.object({ ...envelopeFields, type: v.literal("download.started"), data: v.object(startedFields) }),
	v.object({
		...envelopeFields,
		type: v.literal("download.finished"),
		data: v.object({ ...startedFields, isComplete: v.boolean(), bytesSent: v.optional(v.number()) }),
	}),
	v.object({
		...envelopeFields,
		type: v.literal("download.rejected"),
		data: v.object({
			...downloadFields,
			reason: v.union(
				v.literal("link_used"),
				v.literal("link_expired"),
				v.literal("file_deleted"),
				v.literal("file_expired"),
				v.literal("not_served"),
			),
		}),
	}),
);

export type DownloadEventArgs = Infer<typeof downloadEventValidator>;

const defined = <T extends Record<string, unknown>>(fields: T) =>
	Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T;

/** What Convex takes as the key of a record. */
const isRecordKey = (key: string) => /^(?![$_])[ -~]+$/.test(key);

/**
 * The metadata without the keys Convex can't hold. A link of a download grant may carry one, and an argument with it would
 * be refused on every retry, until the event is lost.
 */
const heldMetadata = (metadata: Record<string, string> | undefined) =>
	metadata && Object.fromEntries(Object.entries(metadata).filter(([key]) => isRecordKey(key)));

function commonData({ key, mediaId, kind, visibility, link }: DownloadEvent["data"]) {
	const { id, maxUses, metadata, grantId } = link;
	return { key, mediaId, kind, visibility, link: defined({ id, maxUses, metadata: heldMetadata(metadata), grantId }) };
}

function startedData(data: Extract<DownloadEvent, { type: "download.started" | "download.finished" }>["data"]) {
	const { use, size, range } = data;
	return defined({ ...commonData(data), use, size, range: range && { start: range.start, end: range.end } });
}

/** `event` with only the fields the validators declare. */
export function downloadEventArgs(event: DownloadEvent): DownloadEventArgs {
	const envelope = { id: event.id, occurredAt: event.occurredAt, apiVersion: 1 as const };
	if (event.type === "download.rejected") {
		return { ...envelope, type: event.type, data: { ...commonData(event.data), reason: event.data.reason } };
	}
	if (event.type === "download.started") return { ...envelope, type: event.type, data: startedData(event.data) };
	const { isComplete, bytesSent } = event.data;
	return { ...envelope, type: event.type, data: defined({ ...startedData(event.data), isComplete, bytesSent }) };
}
