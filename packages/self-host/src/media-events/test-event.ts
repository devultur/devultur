// Testing a webhook: one `webhook.test`, signed like any event and sent right away (never queued), so whoever set up
// an endpoint sees how it answered. It's written to the delivery log and handed to the plugins' `onWebhookDelivery`
// like any other delivery.
import { createWebhookEvent, WEBHOOK_TEST_EVENT } from "@devultur/core";
import type { Context } from "hono";
import { getPluginHooks } from "../plugin-hooks";
import type { WorkerApp } from "../types";
import { type DeliveryRecord, deliverOnce, deliveryReporter, logUndeliverable } from "./delivery";
import { webhookTargetFor } from "./emit";
import { lookupWebhookTarget, unsafeUrlReason, withSigningSecrets } from "./target";

export interface SendTestWebhookOptions {
	/** The webhook to test, by its scope (the plugins' `resolveWebhookTarget` resolve it). Default: the request's. */
	scope?: string;
}

/**
 * Sends a `webhook.test` to a webhook and returns its delivery record: one attempt, now, whatever event types the
 * webhook takes. The webhook of `scope`, else the request's (`config.webhooks`, else the `MEDIA_WEBHOOK_*` vars); null
 * when there's none. One whose secret doesn't resolve, or whose URL is unsafe, is recorded as `undeliverable` and never
 * sent to.
 */
export async function sendTestWebhook(
	context: Context<WorkerApp>,
	options: SendTestWebhookOptions = {},
): Promise<DeliveryRecord | null> {
	const { env } = context;
	const hooks = getPluginHooks(context);
	const target =
		options.scope === undefined
			? webhookTargetFor(context)
			: await lookupWebhookTarget(env, options.scope, hooks.resolveWebhookTarget);
	if (!target) return null;
	const event = createWebhookEvent(WEBHOOK_TEST_EVENT, {});
	const report = deliveryReporter(env, hooks.onWebhookDelivery);
	const signing =
		options.scope === undefined ? await withSigningSecrets(env, target, hooks.resolveWebhookTarget) : target;
	if (!signing?.secrets.length) return logUndeliverable(env, event, target, "no secret resolves for its scope", report);
	const unsafe = unsafeUrlReason(signing.url, signing.allowUnsafeUrl);
	if (unsafe) return logUndeliverable(env, event, signing, unsafe, report);
	return deliverOnce(env, event, signing, report);
}
