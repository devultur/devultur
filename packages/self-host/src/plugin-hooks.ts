// Plugin hooks: decisions plugins take at fixed points of a route, with the request's context. `createWorker()` runs
// the hooks of every plugin in order and hands the composed result to the routes through a context variable.
import type { ObjectLock, WebhookEvent } from "@devultur/core";
import type { Context } from "hono";
import type { DownloadGrantInfo } from "./download-grants";
import type { ImageTransformParams } from "./image/params";
import type { WebhookDelivery } from "./media-events/delivery";
import type { WebhookTargetResolver } from "./media-events/target";
import type { LockAuditRecord } from "./object-lock/audit";
import type { Json } from "./request-state";
import type { DownloadLinkInfo } from "./route-result";
import { reservedClaimName } from "./token-claims";
import type { WorkerEnv } from "./types";

/**
 * What is being issued: a viewer token, an upload token, a download link, a download grant or the transcode runner's
 * token.
 */
export type CredentialKind = "viewer" | "upload" | "download-link" | "download-grant" | "service";

export interface CredentialRequest {
	kind: CredentialKind;
	/** Scopes the credential will carry. */
	scopes: string[];
	/**
	 * What it is bound to: the upload prefix (`asset/…/`), the key of the download link or grant, or the original being
	 * transcoded. For a viewer token, the one media the request asked for, without its visibility: the folder of a
	 * generated key (`video/<id>/`), or exactly that file when it has no trailing slash (`asset/a.zip`). A viewer token
	 * without it opens everything under the storage prefix. The Worker signs the narrower of this and your `res` claim,
	 * and refuses the token when neither is inside the other.
	 */
	path?: string;
	/** Expiry the request asked for (epoch ms). */
	expiresAt: number;
}

export type CredentialDecision =
	/** Refuse: `response` is returned as is. */
	| { allow: false; response: Response }
	/**
	 * Issue it. `expiresAt` (epoch ms) caps the expiry: the Worker uses the earliest of it and the requested one.
	 * `claims` are added to a token's payload (never over the claims the Worker sets itself).
	 */
	| { allow: true; expiresAt?: number; claims?: Record<string, Json> };

export type AllowedCredential = Extract<CredentialDecision, { allow: true }>;

// biome-ignore lint/suspicious/noExplicitAny: any app that mounts the Worker (its own bindings and variables)
type AnyContext = Context<any>;

export type IssueCredentialHook = (
	context: AnyContext,
	request: CredentialRequest,
) => CredentialDecision | Promise<CredentialDecision>;

/** A response refuses the redemption (returned as is, and the use is NOT spent); `null` lets it go on. */
export type BeforeLinkRedeemHook = (
	context: AnyContext,
	link: DownloadLinkInfo,
) => Response | null | Promise<Response | null>;

/**
 * What a download grant is used for: its bearer reads the file's head, issues a link, deletes the file or revokes the
 * grant; or the owner revokes it by its public id.
 */
export type GrantAction = "head" | "issue-link" | "delete-file" | "revoke" | "owner-revoke";

export interface GrantAccessRequest {
	action: GrantAction;
	grant: DownloadGrantInfo;
}

/**
 * Before a download grant is used (or revoked by the owner), once the Worker checked it belongs to the request's storage
 * prefix. A response refuses (returned as is; a refused link spends nothing); `null` lets it go on.
 */
export type AuthorizeGrantHook = (
	context: AnyContext,
	request: GrantAccessRequest,
) => Response | null | Promise<Response | null>;

export interface ImageTransformRequest {
	/** Key of the original, without the storage prefix. */
	key: string;
	params: ImageTransformParams;
	/** An image that is being uploaded with `optimize`, not a variant for a visitor. Refused, it's stored as it came. */
	isUpload?: boolean;
}

/**
 * Before an image variant that isn't stored is generated, by the Worker or by Cloudflare Images (which may have it in its
 * own cache: a GIF's variants are never stored, so every request for one asks). `false` refuses it: the request is
 * redirected to the original, so the image still loads.
 */
export type AuthorizeImageTransformHook = (
	context: AnyContext,
	request: ImageTransformRequest,
) => boolean | Promise<boolean>;

/**
 * What a lock change does: `set` a first (or expired) retention, `extend` it, `shorten` or `remove` it; `hold` or
 * `release` a hold.
 */
export type LockChangeAction = "set" | "extend" | "shorten" | "remove" | "hold" | "release";

export interface LockChangeRequest {
	action: LockChangeAction;
	/** The virtual keys it changes (for a bulk hold by prefix: this page of them). */
	keys: string[];
	/** A bulk hold by prefix: the prefix the request named. */
	prefix?: string;
	before: ObjectLock | null;
	after: ObjectLock | null;
}

export type LockChangeDecision = { allow: false; response: Response } | { allow: true };

/**
 * Before the Worker changes a lock. Refuse with a response, or allow. Approving a governance `shorten`/`remove` asked
 * with `bypassGovernance` takes at least one of these hooks, and all of them must allow it (decision 4 of #3).
 */
export type AuthorizeLockChangeHook = (
	context: AnyContext,
	request: LockChangeRequest,
) => LockChangeDecision | Promise<LockChangeDecision>;

/** After a lock event (change, rejected delete or overwrite, retained original), to store the record elsewhere. */
export type OnLockAuditHook = (context: AnyContext, record: LockAuditRecord) => void | Promise<void>;

/**
 * After a media lifecycle event (and, when `config.webhooks.events` opts in, a transcode or captions one), to deliver
 * it your own way. Runs after the response. While any plugin has one, the Worker's own webhook delivery is skipped.
 */
export type OnMediaEventHook = (context: AnyContext, event: WebhookEvent) => void | Promise<void>;

/**
 * After the delivery log writes a record (an attempt delivered, retrying, failed or dead-lettered; an event dropped or
 * undeliverable), with the event: to keep a delivery history of your own, or to alert. Runs for direct deliveries and
 * in the `WEBHOOK_QUEUE` consumer; a failing hook is logged and never affects delivery.
 */
export type OnWebhookDeliveryHook = (env: WorkerEnv, delivery: WebhookDelivery) => void | Promise<void>;

/** The hooks of every plugin, in plugin order. */
export interface PluginHooks {
	issueCredential: IssueCredentialHook[];
	beforeLinkRedeem: BeforeLinkRedeemHook[];
	authorizeGrant: AuthorizeGrantHook[];
	authorizeImageTransform: AuthorizeImageTransformHook[];
	authorizeLockChange: AuthorizeLockChangeHook[];
	onLockAudit: OnLockAuditHook[];
	onMediaEvent: OnMediaEventHook[];
	resolveWebhookTarget: WebhookTargetResolver[];
	onWebhookDelivery: OnWebhookDeliveryHook[];
}

/** Context variable that carries the hooks to the routes. Internal. */
export const PLUGIN_HOOKS_VARIABLE = "pluginHooks";

const NO_HOOKS: PluginHooks = {
	issueCredential: [],
	beforeLinkRedeem: [],
	authorizeGrant: [],
	authorizeImageTransform: [],
	authorizeLockChange: [],
	onLockAudit: [],
	onMediaEvent: [],
	resolveWebhookTarget: [],
	onWebhookDelivery: [],
};

export function getPluginHooks(context: AnyContext): PluginHooks {
	// Merged over the empty set: a mount that only provides some hooks (a test, an older composer) still works.
	return { ...NO_HOOKS, ...(context.get(PLUGIN_HOOKS_VARIABLE) as Partial<PluginHooks> | undefined) };
}

const earliest = (current: number | undefined, next: number | undefined) =>
	current === undefined ? next : next === undefined ? current : Math.min(current, next);

// A token carrying a reserved claim is always refused at the gate: fail at issue time, naming the claim, instead.
function assertNoReservedClaim(claims: Record<string, Json>): void {
	const reserved = reservedClaimName(claims);
	if (!reserved) return;
	throw new Error(
		`Devultur: an issueCredential hook added the claim \`${reserved}\`, which is reserved: a token carrying it is refused. Use another name.`,
	);
}

/**
 * Runs every `issueCredential` hook in plugin order. The first refusal wins; otherwise the earliest `expiresAt` and the
 * claims of all of them (a later plugin's claim replaces an earlier one with the same name). No hook: allow. Throws
 * when a hook adds a reserved claim (`RESERVED_CLAIM_NAMES`).
 */
export async function decideCredential(context: AnyContext, request: CredentialRequest): Promise<CredentialDecision> {
	let expiresAt: number | undefined;
	let claims: Record<string, Json> | undefined;
	for (const hook of getPluginHooks(context).issueCredential) {
		const decision = await hook(context, request);
		if (!decision.allow) return decision;
		expiresAt = earliest(expiresAt, decision.expiresAt);
		if (!decision.claims) continue;
		assertNoReservedClaim(decision.claims);
		claims = { ...claims, ...decision.claims };
	}
	return { allow: true, ...(expiresAt !== undefined ? { expiresAt } : {}), ...(claims ? { claims } : {}) };
}

/** Runs the `beforeLinkRedeem` hooks in plugin order: the first response refuses. */
export async function gateLinkRedemption(context: AnyContext, link: DownloadLinkInfo): Promise<Response | null> {
	for (const hook of getPluginHooks(context).beforeLinkRedeem) {
		const refusal = await hook(context, link);
		if (refusal) return refusal;
	}
	return null;
}

/** Runs the `authorizeGrant` hooks in plugin order: the first response refuses. */
export async function gateGrantAccess(context: AnyContext, request: GrantAccessRequest): Promise<Response | null> {
	for (const hook of getPluginHooks(context).authorizeGrant) {
		const refusal = await hook(context, request);
		if (refusal) return refusal;
	}
	return null;
}

/**
 * Runs the `authorizeLockChange` hooks in plugin order: the first refusal wins. `isApproved`: at least one hook ran and
 * all allowed, which is what a governance bypass needs. No hook: allowed, but not approved.
 */
export async function decideLockChange(
	context: AnyContext,
	request: LockChangeRequest,
): Promise<{ allow: false; response: Response } | { allow: true; isApproved: boolean }> {
	const hooks = getPluginHooks(context).authorizeLockChange;
	for (const hook of hooks) {
		const decision = await hook(context, request);
		if (!decision.allow) return decision;
	}
	return { allow: true, isApproved: hooks.length > 0 };
}

/** Earliest of a requested expiry and the plugins' cap, in the unit of `requested` (`toUnit` converts the cap). */
export function cappedExpiry(requested: number, cap: number | undefined, toUnit: (epochMs: number) => number): number {
	return cap === undefined ? requested : Math.min(requested, toUnit(cap));
}

/** The plugins' claims under the Worker's own: a plugin can add claims, never replace one the Worker set. */
export function withPluginClaims(
	claims: Record<string, unknown>,
	decision: AllowedCredential,
): Record<string, unknown> {
	return { ...decision.claims, ...claims };
}

/**
 * Runs the `authorizeImageTransform` hooks in plugin order: all of them must allow it. No hook: allowed. One that throws
 * refuses, and the original is served: a plugin's failure doesn't break the image.
 */
export async function isImageTransformAllowed(context: AnyContext, request: ImageTransformRequest): Promise<boolean> {
	try {
		for (const hook of getPluginHooks(context).authorizeImageTransform) {
			if (!(await hook(context, request))) return false;
		}
		return true;
	} catch (error) {
		console.error("[image-transforms] authorizeImageTransform failed:", error);
		return false;
	}
}
