---
"@devultur/self-host": minor
---

`onWebhookDelivery` plugin hook: it gets each record the webhook delivery log writes (delivered, retrying, failed,
dead-lettered, undeliverable, dropped), with its event, both for direct deliveries and in `createWebhookConsumer({
plugins })`. Use it to keep a delivery history of your own or to alert. A hook that throws is logged and never affects
delivery. `WebhookDelivery` and `OnWebhookDeliveryHook` are exported.
