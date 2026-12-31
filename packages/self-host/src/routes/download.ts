// Single-use download links. `POST /v1/token/download` (credential with `media:read`) creates state in the DO
// `DownloadLink` and returns `/v1/download/{id}`: the id is opaque (128 bits) and is NOT the credential. `GET /v1/download/{id}`
// carries no credential: it consumes a use in the DO and streams the file in THAT same response (with `Range`). A "use" =
// a redemption = a request: with `maxUses: 1` a download manager can't resume (it requests another link or uses
// `maxUses` > 1). If the Worker fails to serve it, the use is given back. There's no redirect to a signed URL: nothing reusable leaves the worker. With the `beforeLinkRedeem`
// hook (e.g. a delivery limit), the link is read without consuming it and the hook decides before redeeming.
import { contentDispositionAttachment, DownloadGrantLimits, relativeMediaPath, TokenScope } from "@devultur/core";
import { type Context, Hono } from "hono";
import {
	DownloadLinkPath,
	type DownloadLinkRecord,
	type LinkRefusalBody,
	linkInfoOf,
	REPORT_REFUSALS_QUERY,
} from "../download-link";
import { randomBase64Url } from "../grant-credential";
import { contentDispositionInline, storageKey } from "../helpers";
import {
	downloadWebhookScope,
	type ReportedLink,
	reportDownload,
	reportRejection,
} from "../media-events/download-events";
import { cappedExpiry, decideCredential, gateLinkRedemption, getPluginHooks } from "../plugin-hooks";
import { getRequestState } from "../request-state";
import { addRouteResult } from "../route-result";
import type { WorkerApp } from "../types";
import { contentSafety } from "./content-safety";
import { parseMetadata } from "./grant-shared";
import { expiredResponse, isObjectExpired, streamObject } from "./object-response";

const DEFAULT_LINK_TTL_SECONDS = 15 * 60;
export const MAX_LINK_TTL_SECONDS = 7 * 24 * 60 * 60;
export const MAX_LINK_USES = 100;
const LINK_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

type WorkerContext = Context<WorkerApp>;

interface DownloadLinkRequest {
	key?: unknown;
	expiresIn?: unknown;
	maxUses?: unknown;
	filename?: unknown;
	metadata?: unknown;
}

const newLinkId = () => randomBase64Url(16);

function linkStub(namespace: DurableObjectNamespace, linkId: string) {
	return namespace.get(namespace.idFromName(linkId));
}

const isIntegerIn = (value: unknown, max: number): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= max;

/** A key every receiver can hold: Convex, for one, refuses an object with any other. */
const isPortableKey = (key: string) => /^(?![$_])[ -~]+$/.test(key);

function parseLinkRequest(body: DownloadLinkRequest) {
	const key = typeof body.key === "string" ? body.key : "";
	if (relativeMediaPath(key) === null) {
		return { error: "key must be a visibility-prefixed media key", code: "invalid_key" };
	}
	const expiresIn = body.expiresIn ?? DEFAULT_LINK_TTL_SECONDS;
	if (!isIntegerIn(expiresIn, MAX_LINK_TTL_SECONDS)) {
		return { error: `expiresIn must be 1..${MAX_LINK_TTL_SECONDS} seconds`, code: "invalid_expires_in" };
	}
	const maxUses = body.maxUses ?? 1;
	if (!isIntegerIn(maxUses, MAX_LINK_USES)) {
		return { error: `maxUses must be 1..${MAX_LINK_USES}`, code: "invalid_max_uses" };
	}
	const filename = typeof body.filename === "string" && body.filename ? body.filename : undefined;
	const metadata = parseMetadata(body.metadata, DownloadGrantLimits.MAX_METADATA_BYTES);
	if (metadata === null) {
		return { error: "metadata must map strings to strings, 1 KB at most", code: "invalid_metadata" };
	}
	if (metadata && !Object.keys(metadata).every(isPortableKey)) {
		return { error: "metadata keys must be ASCII and not start with $ or _", code: "invalid_metadata" };
	}
	return { key, expiresIn, maxUses, filename, metadata };
}

/** `POST /v1/token/download` `{ key, expiresIn?, maxUses?, filename?, metadata? }` → `{ id, url, expiresAt, maxUses }`. */
export async function handleDownloadLink(context: WorkerContext): Promise<Response> {
	const namespace = context.env.DOWNLOAD_LINKS;
	if (!namespace) return context.json({ error: "Download links are not configured", code: "not_configured" }, 501);
	const parsed = parseLinkRequest(((await context.req.json().catch(() => null)) ?? {}) as DownloadLinkRequest);
	if ("error" in parsed) return context.json(parsed, 400);

	const fullKey = storageKey(context, parsed.key);
	const object = await context.env.MEDIA_BUCKET.head(fullKey);
	if (!object) return context.json({ error: "Not found" }, 404);
	// A link is access: past `expiresAt` there's none to give, even for a retained file (retention doesn't extend it).
	if (isObjectExpired(object.customMetadata)) return expiredResponse();

	// The link doesn't outlive the file's `expiresAt`, nor whatever the `issueCredential` hook allows.
	const objectExpiresAt = Number(object.customMetadata?.expiresAt) || Infinity;
	const requestedExpiresAt = Math.min(Date.now() + parsed.expiresIn * 1000, objectExpiresAt);
	const decision = await decideCredential(context, {
		kind: "download-link",
		scopes: [TokenScope.MEDIA_READ],
		path: parsed.key,
		expiresAt: requestedExpiresAt,
	});
	if (!decision.allow) return decision.response;
	const expiresAt = cappedExpiry(requestedExpiresAt, decision.expiresAt, (epochMs) => epochMs);
	const scope = getRequestState(context);
	const created = await storeLink(context, namespace, {
		storageKey: fullKey,
		key: parsed.key,
		expiresAt,
		maxUses: parsed.maxUses,
		...(parsed.filename ? { filename: parsed.filename } : {}),
		storagePrefix: scope.storagePrefix,
		...(scope.context ? { context: scope.context } : {}),
		...(parsed.metadata ? { metadata: parsed.metadata } : {}),
	});
	if (!created) return context.json({ error: "Could not create the download link" }, 500);
	return context.json({ ...created, expiresAt, maxUses: parsed.maxUses });
}

/** Stores a new link in its `DownloadLink` and returns its id and URL, or null if it couldn't be stored. */
export async function storeLink(
	context: WorkerContext,
	namespace: DurableObjectNamespace,
	link: Omit<DownloadLinkRecord, "uses" | "webhookScope" | "reportedRefusals">,
): Promise<{ id: string; url: string } | null> {
	const linkId = newLinkId();
	const webhookScope = downloadWebhookScope(context);
	const record = { ...link, ...(webhookScope ? { webhookScope } : {}) };
	const created = await linkStub(namespace, linkId).fetch(`https://download-link${DownloadLinkPath.CREATE}`, {
		method: "POST",
		body: JSON.stringify(record),
	});
	if (!created.ok) return null;
	return { id: linkId, url: `${new URL(context.req.url).origin}/v1/download/${linkId}` };
}

function attachmentDisposition(record: DownloadLinkRecord, storedDisposition: string | undefined): string {
	if (record.filename) return contentDispositionAttachment(record.filename);
	const fallback = storedDisposition ?? contentDispositionInline(record.key.split("/").pop() || "download");
	return fallback.startsWith("inline") ? `attachment${fallback.slice("inline".length)}` : fallback;
}

const callLink = (stub: DurableObjectStub, path: string) =>
	stub.fetch(`https://download-link${path}${REPORT_REFUSALS_QUERY}`, { method: "POST" });

/** The answer for a link that can't be redeemed, told to its webhook the first time. */
async function relayLinkFailure(context: WorkerContext, linkId: string, response: Response): Promise<Response> {
	if (response.status !== 410) return new Response(response.body, response);
	const { report, ...body } = (await response.json()) as LinkRefusalBody;
	if (report) reportRejection(context, { id: linkId, record: report }, body.code);
	return Response.json(body, { status: response.status });
}

/** With `beforeLinkRedeem` hooks, asks them BEFORE redeeming: a refusal doesn't spend the use. Without, nothing to ask. */
async function gateRedemption(
	context: WorkerContext,
	linkId: string,
	stub: DurableObjectStub,
): Promise<Response | null> {
	if (getPluginHooks(context).beforeLinkRedeem.length === 0) return null;
	const peeked = await callLink(stub, DownloadLinkPath.PEEK);
	if (!peeked.ok) return relayLinkFailure(context, linkId, peeked);
	return gateLinkRedemption(context, linkInfoOf((await peeked.json()) as DownloadLinkRecord));
}

const download = new Hono<WorkerApp>();

download.use("*", contentSafety);

download.get("/:linkId", async (context) => {
	// Hono enruta HEAD al GET: un HEAD (previsualizador de links) no debe gastar el uso.
	if (context.req.method === "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET" } });
	const linkId = context.req.param("linkId");
	const namespace = context.env.DOWNLOAD_LINKS;
	if (!namespace || !LINK_ID_PATTERN.test(linkId)) return context.json({ error: "Not found" }, 404);

	const stub = linkStub(namespace, linkId);
	const blocked = await gateRedemption(context, linkId, stub);
	if (blocked) return blocked;
	const redeemed = await callLink(stub, DownloadLinkPath.REDEEM);
	if (!redeemed.ok) return relayLinkFailure(context, linkId, redeemed);
	const record = (await redeemed.json()) as DownloadLinkRecord;
	try {
		const response = await serveLink(context, { id: linkId, record });
		if (response.status >= 500) await refundUse(stub);
		return response;
	} catch (error) {
		await refundUse(stub);
		throw error;
	}
});

/** The storage or the Worker failed, not the reader: a single-use link has to work when they try again. */
async function refundUse(stub: DurableObjectStub): Promise<void> {
	await callLink(stub, DownloadLinkPath.REFUND).catch((error: unknown) => {
		console.error("[download] the use of a link that failed wasn't given back:", error);
	});
}

async function serveLink(context: WorkerContext, link: ReportedLink): Promise<Response> {
	const { record } = link;
	const object = await context.env.MEDIA_BUCKET.get(record.storageKey);
	// The link exists; its file doesn't anymore (deleted, by its owner or a download grant).
	if (!object) {
		reportRejection(context, link, "file_deleted");
		return context.json({ error: "This link's file was deleted", code: "file_gone" }, 410);
	}
	if (isObjectExpired(object.customMetadata)) {
		reportRejection(context, link, "file_expired");
		return expiredResponse();
	}
	addRouteResult(context, { redeemedLink: linkInfoOf(record) });

	const headers = new Headers({
		"Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
		"Cache-Control": "private, no-store",
		"Content-Disposition": attachmentDisposition(record, object.httpMetadata?.contentDisposition),
	});
	const { response, kind } = await streamObject({
		bucket: context.env.MEDIA_BUCKET,
		keysBucket: context.env.KEYS_BUCKET,
		fullKey: record.storageKey,
		object,
		headers,
		range: context.req.header("Range"),
	});
	return reportDownload(context, link, { response, size: object.size, isFromR2: kind !== "other" });
}

export { download };
