// Durable Object `DownloadLink`: the state of ONE download link (one instance per id, `idFromName(id)`). A
// single-use link needs an atomic counter and KV is eventually consistent; a DO serializes requests to the
// same instance, and the redemption runs inside `blockConcurrencyWhile`: the `get → uses+1 → put` never interleaves
// with another redemption (even if a non-storage await is added), so two simultaneous redemptions never
// consume the same use. An alarm on expiry clears the state. No `cloudflare:workers` import (a class with `fetch`): it can be instantiated in Node tests with a fake
// storage.
import type { PluginContext } from "./request-state";
import type { DownloadLinkInfo } from "./route-result";

export interface DownloadLinkRecord {
	/** Full storage key (with the storage prefix). */
	storageKey: string;
	/** Virtual key (`{visibility}/…`). */
	key: string;
	/** Epoch ms. */
	expiresAt: number;
	maxUses: number;
	uses: number;
	filename?: string;
	/** Storage prefix the link was issued under. */
	storagePrefix: string;
	/** Plugin context of the request that issued the link (opaque to the Worker). */
	context?: PluginContext;
	/** Public id (`dgr_…`) of the download grant that issued the link. */
	grantId?: string;
	/** Opaque metadata the link was issued with. */
	metadata?: Record<string, string>;
	/** Scope of the webhook that takes this link's `download.*` events. Without one, nothing is reported. */
	webhookScope?: string;
	/** Refusals already reported: each is once per link, however many times somebody opens it. */
	reportedRefusals?: LinkRefusal[];
}

/** What a plugin gets to know of a link. */
export function linkInfoOf({ storagePrefix, key, context }: DownloadLinkRecord): DownloadLinkInfo {
	return { storagePrefix, key, ...(context ? { context } : {}) };
}

/** Why a link can't be redeemed any more. */
export type LinkRefusal = "link_used" | "link_expired";

/**
 * Body of a `410` of the object. `report`: the link, the first time it's refused for this. It never leaves the Worker, so
 * the object only gives it to one that asks (`?report=1`): during a rollout, an older Worker relays the body as is.
 */
export interface LinkRefusalBody {
	error: string;
	code: LinkRefusal;
	report?: DownloadLinkRecord;
}

export const DownloadLinkPath = {
	CREATE: "/create",
	REDEEM: "/redeem",
	/** Reads the link without consuming a use (same 404/410 as redemption): the `beforeLinkRedeem` hook decides first. */
	PEEK: "/peek",
	/** Gives back the use that `REDEEM` consumed for a file that the Worker then failed to read. */
	REFUND: "/refund",
} as const;

/** Query of `REDEEM` and `PEEK` from a Worker that takes `report` out of a refusal. */
export const REPORT_REFUSALS_QUERY = "?report=1";

/** Storage surface of a DO that the class uses (the Workers one satisfies it; tests pass a Map). */
export interface DownloadLinkStorage {
	get<T>(key: string): Promise<T | undefined>;
	put<T>(key: string, value: T): Promise<void>;
	deleteAll(): Promise<void>;
	setAlarm(scheduledTime: number): Promise<void>;
}

/** Surface of the `DurableObjectState` the class uses. */
export interface DownloadLinkState {
	storage: DownloadLinkStorage;
	blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

const RECORD_KEY = "link";

const REFUSAL_MESSAGES: Record<LinkRefusal, string> = {
	link_expired: "This download link has expired",
	link_used: "This download link was already used",
};

function refusalOf(record: DownloadLinkRecord): LinkRefusal | null {
	if (record.expiresAt <= Date.now()) return "link_expired";
	return record.uses >= record.maxUses ? "link_used" : null;
}

export class DownloadLink {
	private readonly state: DownloadLinkState;
	private readonly storage: DownloadLinkStorage;

	constructor(state: DownloadLinkState) {
		this.state = state;
		this.storage = state.storage;
	}

	async fetch(request: Request): Promise<Response> {
		const { pathname, search } = new URL(request.url);
		const canReport = search === REPORT_REFUSALS_QUERY;
		if (request.method !== "POST") return new Response(null, { status: 405 });
		if (pathname === DownloadLinkPath.CREATE) return this.state.blockConcurrencyWhile(() => this.create(request));
		if (pathname === DownloadLinkPath.REDEEM) return this.state.blockConcurrencyWhile(() => this.redeem(canReport));
		if (pathname === DownloadLinkPath.PEEK) return this.state.blockConcurrencyWhile(() => this.peek(canReport));
		if (pathname === DownloadLinkPath.REFUND) return this.state.blockConcurrencyWhile(() => this.refund());
		return new Response(null, { status: 404 });
	}

	private async create(request: Request): Promise<Response> {
		if (await this.storage.get<DownloadLinkRecord>(RECORD_KEY)) {
			return Response.json({ error: "Link id already in use", code: "link_exists" }, { status: 409 });
		}
		const record = (await request.json()) as DownloadLinkRecord;
		await this.storage.put(RECORD_KEY, { ...record, uses: 0 });
		await this.storage.setAlarm(record.expiresAt);
		return Response.json({ ok: true }, { status: 201 });
	}

	/** The record if it still has a use left, or the response explaining why not: 404 if it never existed (or the alarm already
	 *  cleared it), 410 if it expired or was already used. */
	private async usableRecord(canReport: boolean): Promise<DownloadLinkRecord | Response> {
		const record = await this.storage.get<DownloadLinkRecord>(RECORD_KEY);
		if (!record) return Response.json({ error: "Download link not found", code: "link_not_found" }, { status: 404 });
		const refusal = refusalOf(record);
		return refusal ? this.refuse(record, refusal, canReport) : record;
	}

	private async refuse(record: DownloadLinkRecord, code: LinkRefusal, canReport: boolean): Promise<Response> {
		const reported = record.reportedRefusals ?? [];
		const shouldReport = canReport && record.webhookScope !== undefined && !reported.includes(code);
		if (shouldReport) await this.storage.put(RECORD_KEY, { ...record, reportedRefusals: [...reported, code] });
		const body: LinkRefusalBody = { error: REFUSAL_MESSAGES[code], code, ...(shouldReport ? { report: record } : {}) };
		return Response.json(body, { status: 410 });
	}

	private async peek(canReport: boolean): Promise<Response> {
		const record = await this.usableRecord(canReport);
		return record instanceof Response ? record : Response.json(record);
	}

	/** Consumes ONE use. */
	private async redeem(canReport: boolean): Promise<Response> {
		const record = await this.usableRecord(canReport);
		if (record instanceof Response) return record;
		const consumed = { ...record, uses: record.uses + 1 };
		await this.storage.put(RECORD_KEY, consumed);
		return Response.json(consumed);
	}

	private async refund(): Promise<Response> {
		const record = await this.storage.get<DownloadLinkRecord>(RECORD_KEY);
		if (record && record.uses > 0) await this.storage.put(RECORD_KEY, { ...record, uses: record.uses - 1 });
		return new Response(null, { status: 204 });
	}

	async alarm(): Promise<void> {
		await this.storage.deleteAll();
	}
}
