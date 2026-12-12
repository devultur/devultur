---
"@devultur/core": minor
"@devultur/self-host": minor
"@devultur/convex": minor
---

A `webhook.test` event to check a webhook endpoint. `sendTestWebhook(context, { scope? })` from `@devultur/self-host`
sends one right away (never queued, whatever `events` the webhook lists) and returns its delivery record, also handed to
`onWebhookDelivery`. `isWebhookTestEvent` and `WEBHOOK_TEST_EVENT` come from `@devultur/core`; `handleWebhook` and the
Convex component acknowledge the event and apply nothing.
