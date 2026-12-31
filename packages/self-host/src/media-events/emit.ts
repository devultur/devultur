// Emitting media events from a route. A request's events are collected and handed off once, after the route (one
// `waitUntil`, one `sendBatch` per 100): to the plugins' `onMediaEvent` hooks when there are any (they replace the
// built-in delivery), else signed to their webhook, through `WEBHOOK_QUEUE` when bound. A failure is logged, never
// surfaced to the caller.
import {
	createWebhookEvent,
	isWebhookTestEvent,
	type MediaChangedData,
	type MediaDeletedData,
	type MediaEvent,
	type WebhookEvent,
} from "@devultur/core";
import type { Context, MiddlewareHandler } from "hono";
import { inBackground } from "../background";
import type { WorkerPlugin } from "../plugin";
import { getPluginHooks } from "../plugin-hooks";
import { getRequestState, type WebhookConfig } from "../request-state";
import type { WorkerApp, WorkerEnv } from "../types";
import {
	type DeliveryReporter,
	deliverOnce,
	deliveryReporter,
	logDropped,
	logUndeliverable,
	type WebhookMessage,
} from "./delivery";
import {
	toWebhookTarget,
	unsafeUrlReason,
	type WebhookTarget,
	type WebhookTargetResolver,
	webhookTargetOf,
	webhookTargetOfScope,
	withSigningSecrets,
} from "./target";

type EmitContext = Context<WorkerApp>;

/** Messages per `sendBatch` (the Queues limit). */
const QUEUE_BATCH_LIMIT = 100;
/**
 * Events delivered directly (no queue) per request or `sendMediaEvents` call: each costs a fetch and a KV write, and a
 * Worker invocation has a subrequest limit. The rest are logged as dropped: bind `WEBHOOK_QUEUE` for bulk changes.
 */
export const MAX_DIRECT_DELIVERIES = 10;

/** Waits between the attempts to hand a batch to the queue: a send that fails is usually fine a moment later. */
const QUEUE_RETRY_WAITS_MS = [200, 1_000];
/**
 * The runtime cancels what runs after a response at 30 s: a queue that hangs can't use it up, or the direct attempt would
 * never come.
 */
const QUEUE_TRY_LIMIT_MS = 3_000;
const QUEUE_TOTAL_LIMIT_MS = 10_000;

/** Context variable collecting the request's events until the route is done. Internal. */
export const MEDIA_EVENTS_VARIABLE = "mediaEvents";

export interface PendingMediaEvent {
	event: WebhookEvent;
	target: WebhookTarget | null;
}

const chunk = <T>(items: T[], size: number): T[][] =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

const isLifecycle = (event: WebhookEvent) => event.type === "media.deleted" || event.type === "media.changed";

/** How many direct deliveries are left to spend. */
interface DirectBudget {
	remaining: number;
}

type DeliveryHook = "resolveWebhookTarget" | "onWebhookDelivery";

interface SendOptions {
	budget?: DirectBudget;
	/** Resolve the secrets of a target that has none yet (a per-request webhook that left them out). */
	resolvers?: readonly WebhookTargetResolver[];
	/** Gets each record a direct delivery logs (the plugins' `onWebhookDelivery`). */
	report?: DeliveryReporter;
	/** Throw what the queue refuses instead of delivering it directly: the caller can send it again. */
	isRefusalThrown?: boolean;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One try. A queue that took it but answered late gets it twice: the events keep their id. */
async function trySend(queue: Queue<WebhookMessage>, batch: WebhookMessage[]): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const limit = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`no answer in ${QUEUE_TRY_LIMIT_MS} ms`)), QUEUE_TRY_LIMIT_MS);
	});
	try {
		await Promise.race([queue.sendBatch(batch.map((body) => ({ body }))), limit]);
	} finally {
		clearTimeout(timer);
	}
}

/** Hands one batch to the queue. Returns why not, when it didn't take it on any try. */
async function sendBatch(queue: Queue<WebhookMessage>, batch: WebhookMessage[], waits: number[]): Promise<unknown> {
	for (const waitMs of [...waits, null]) {
		try {
			await trySend(queue, batch);
			return null;
		} catch (error) {
			console.error(`[media-webhook] the queue didn't take ${batch.length} events:`, error);
			if (waitMs === null) return error ?? new Error("the queue refused the events");
			await wait(waitMs);
		}
	}
	return null;
}

interface Refused {
	events: WebhookEvent[];
	error: unknown;
}

/**
 * Queues `events` by scope. Returns the ones the queue didn't take: a batch that failed can't cost the others. Once one
 * was refused, the rest get a single try each while there is time.
 */
export async function enqueue(queue: Queue<WebhookMessage>, scope: string, events: WebhookEvent[]): Promise<Refused> {
	const refused: Refused = { events: [], error: null };
	const giveUpAt = Date.now() + QUEUE_TOTAL_LIMIT_MS;
	for (const batch of chunk(events, QUEUE_BATCH_LIMIT)) {
		const messages = batch.map((event) => ({ event, scope }));
		const hasTime = refused.events.length === 0 || Date.now() < giveUpAt;
		const waits = refused.events.length === 0 ? QUEUE_RETRY_WAITS_MS : [];
		const error = hasTime ? await sendBatch(queue, messages, waits) : refused.error;
		if (error === null) continue;
		refused.events.push(...batch);
		refused.error = error;
	}
	return refused;
}

/**
 * The target of what goes out directly. What the queue refused is resolved again, as its consumer would: by now the
 * endpoint may be gone, or have another secret.
 */
async function directTarget(env: WorkerEnv, target: WebhookTarget, resolvers: readonly WebhookTargetResolver[]) {
	if (!env.WEBHOOK_QUEUE || resolvers.length === 0) return withSigningSecrets(env, target, resolvers);
	try {
		return await webhookTargetOfScope(env, target.scope, resolvers);
	} catch (error) {
		console.error(`[media-webhook] scope ${target.scope} didn't resolve:`, error);
		return null;
	}
}

/** A test goes to any endpoint: it checks the endpoint, whatever event types it takes. */
const isWantedBy = (target: WebhookTarget) => (event: WebhookEvent) =>
	isWebhookTestEvent(event) || target.events.includes(event.type);

/**
 * Hands `events` to `target`: queued (by scope) with `WEBHOOK_QUEUE`. Without one, or for what it didn't take, one
 * attempt each, within the budget, signed with the secrets its scope resolves to then when it carries none.
 */
export async function sendToTarget(
	env: WorkerEnv,
	target: WebhookTarget,
	events: WebhookEvent[],
	options: SendOptions = {},
): Promise<void> {
	const budget = options.budget ?? { remaining: MAX_DIRECT_DELIVERIES };
	const unsafe = unsafeUrlReason(target.url, target.allowUnsafeUrl);
	if (unsafe) {
		console.error(`[media-webhook] not sent to ${target.url}: ${unsafe}`);
		return;
	}
	const wanted = events.filter(isWantedBy(target));
	if (wanted.length === 0) return;
	const refused = env.WEBHOOK_QUEUE ? await enqueue(env.WEBHOOK_QUEUE, target.scope, wanted) : null;
	if (refused?.events.length === 0) return;
	if (refused && options.isRefusalThrown) throw refused.error;
	const signing = await directTarget(env, target, options.resolvers ?? []);
	// What the endpoint has turned off since then isn't lost: nobody wants it.
	const direct = refused && signing ? refused.events.filter(isWantedBy(signing)) : (refused?.events ?? wanted);
	const now = direct.slice(0, budget.remaining);
	budget.remaining -= now.length;
	const dropped = direct.slice(now.length);
	if (dropped.length > 0) {
		const reason = refused ? "the queue refused them" : "bind WEBHOOK_QUEUE for bulk changes";
		console.error(`[media-webhook] ${dropped.length} events to ${target.url} dropped: ${reason}`);
	}
	const unsendable = signing
		? unsafeUrlReason(signing.url, signing.allowUnsafeUrl)
		: "no secret resolves for its scope";
	if (unsendable) console.error(`[media-webhook] ${now.length} events (scope ${target.scope}) dropped: ${unsendable}`);
	await Promise.all([
		...now.map((event) =>
			signing && !unsendable
				? deliverOnce(env, event, signing, options.report)
				: logUndeliverable(env, event, target, unsendable ?? "", options.report),
		),
		...dropped.map((event) =>
			logDropped(env, event, target, { wasQueueDown: refused !== null, report: options.report }),
		),
	]);
}

async function runHooks(context: EmitContext, pending: PendingMediaEvent[]): Promise<void> {
	const hooks = getPluginHooks(context).onMediaEvent;
	const wanted = pending.filter(({ event, target }) => isLifecycle(event) || target?.events.includes(event.type));
	const runs = wanted.flatMap(({ event }) => hooks.map((hook) => Promise.resolve().then(() => hook(context, event))));
	for (const result of await Promise.allSettled(runs)) {
		if (result.status === "rejected") console.error("[media-webhook] onMediaEvent hook failed:", result.reason);
	}
}

/** The events of each target, in order: one batch per scope. */
function byTarget(pending: PendingMediaEvent[]): Array<{ target: WebhookTarget; events: WebhookEvent[] }> {
	const groups = new Map<string, { target: WebhookTarget; events: WebhookEvent[] }>();
	for (const { event, target } of pending) {
		if (!target) continue;
		const group = groups.get(target.scope) ?? { target, events: [] };
		group.events.push(event);
		groups.set(target.scope, group);
	}
	return [...groups.values()];
}

async function deliver(context: EmitContext, pending: PendingMediaEvent[]): Promise<void> {
	try {
		if (getPluginHooks(context).onMediaEvent.length > 0) {
			await runHooks(context, pending);
			return;
		}
		const budget = { remaining: MAX_DIRECT_DELIVERIES };
		const hooks = getPluginHooks(context);
		const options = {
			budget,
			resolvers: hooks.resolveWebhookTarget,
			report: deliveryReporter(context.env, hooks.onWebhookDelivery),
		};
		for (const { target, events } of byTarget(pending)) await sendToTarget(context.env, target, events, options);
	} catch (error) {
		console.error("[media-webhook] delivery failed:", error);
	}
}

/** Middleware of `createWorker()`: collects the request's events and hands them off once, after the route. */
export const collectMediaEvents: MiddlewareHandler<WorkerApp> = async (context, next) => {
	const pending: PendingMediaEvent[] = [];
	context.set(MEDIA_EVENTS_VARIABLE, pending);
	await next();
	if (pending.length > 0) await inBackground(context, deliver(context, pending.splice(0)));
};

/** Hands off events of something that ends after the route, when the request's are already gone (a download). */
export const deliverMediaEvents = (context: EmitContext, events: WebhookEvent[], target: WebhookTarget) =>
	deliver(
		context,
		events.map((event) => ({ event, target })),
	);

export interface EmitOptions {
	/** Where to send them. Default: the request's scope (`config.webhooks`, else the `MEDIA_WEBHOOK_*` vars). */
	target?: WebhookTarget | null;
}

export interface ProcessingEmitOptions extends EmitOptions {
	/** The event's id, for one that can be reported again: every report of it carries the same. Default: a new one. */
	id?: string;
	/** When it happened. Default: now. */
	occurredAt?: Date;
}

/** The webhook a request's events go to: `target` when given (null: none), else the request scope's. */
export function webhookTargetFor(context: EmitContext, target?: WebhookTarget | null): WebhookTarget | null {
	return target !== undefined ? target : webhookTargetOf(getRequestState(context).config, context.env);
}

/**
 * The webhook a request's job callbacks are signed with (as `webhookTargetFor`), its secrets resolved now when the
 * request state left them out. Null without one, or when its scope no longer resolves: then they go unsigned.
 */
export async function signingTargetFor(
	context: EmitContext,
	target?: WebhookTarget | null,
): Promise<WebhookTarget | null> {
	const unresolved = webhookTargetFor(context, target);
	if (!unresolved) return null;
	return withSigningSecrets(context.env, unresolved, getPluginHooks(context).resolveWebhookTarget);
}

/** Emits `events`: collected until the route is done (outside `createWorker()`, handed off right away). */
export async function emitMediaEvents(
	context: EmitContext,
	events: WebhookEvent[],
	options: EmitOptions = {},
): Promise<void> {
	if (events.length === 0) return;
	const target = webhookTargetFor(context, options.target);
	const pending = events.map((event) => ({ event, target }));
	const collected = context.get(MEDIA_EVENTS_VARIABLE) as PendingMediaEvent[] | undefined;
	if (collected) {
		collected.push(...pending);
		return;
	}
	await inBackground(context, deliver(context, pending));
}

export function emitMediaDeleted(context: EmitContext, data: MediaDeletedData, options?: EmitOptions): Promise<void> {
	return emitMediaEvents(context, [createWebhookEvent("media.deleted", data)], options);
}

export function emitMediaChanged(context: EmitContext, data: MediaChangedData, options?: EmitOptions): Promise<void> {
	return emitMediaEvents(context, [createWebhookEvent("media.changed", data)], options);
}

/** A transcode or captions event, in the envelope, for an endpoint that opted in to it. */
export function emitProcessingEvent(
	context: EmitContext,
	event: MediaEvent,
	{ id, occurredAt, ...options }: ProcessingEmitOptions = {},
): Promise<void> {
	const envelope = createWebhookEvent(event.event, event, occurredAt);
	return emitMediaEvents(context, [id ? { ...envelope, id } : envelope], options);
}

/**
 * Sends events from the Worker's own code, outside a request (the `onDeleted` of `deletePrefixRespectingLocks`, a
 * sweeper): to `webhooks` (with its `scope`: it throws without one), else the `MEDIA_WEBHOOK_*` vars. Plugin hooks
 * don't run here, so `webhooks` needs its `secret`: without one, direct delivery logs the events as undeliverable (a
 * queued event still resolves its scope in the consumer). Call your own hooks instead. Without
 * `WEBHOOK_QUEUE`, at most `MAX_DIRECT_DELIVERIES` per call are delivered. Await it, or hand it to `ctx.waitUntil`.
 *
 * When the queue refuses them it rejects, so you can send them again. With `plugins` (the ones your consumer has) it
 * does as a request: one direct attempt, to the endpoint that their `resolveWebhookTarget` gives, told to their
 * `onWebhookDelivery`.
 */
export async function sendMediaEvents(
	env: WorkerEnv,
	events: WebhookEvent[],
	options: { webhooks?: WebhookConfig; plugins?: readonly Pick<WorkerPlugin, DeliveryHook>[] } = {},
): Promise<void> {
	const target = options.webhooks ? toWebhookTarget(options.webhooks) : webhookTargetOf(undefined, env);
	if (!target || events.length === 0) return;
	const { plugins } = options;
	if (!plugins) return sendToTarget(env, target, events, { isRefusalThrown: true });
	const resolvers = plugins.flatMap(({ resolveWebhookTarget }) => resolveWebhookTarget ?? []);
	const hooks = plugins.flatMap(({ onWebhookDelivery }) => onWebhookDelivery ?? []);
	await sendToTarget(env, target, events, { resolvers, report: deliveryReporter(env, hooks) });
}
