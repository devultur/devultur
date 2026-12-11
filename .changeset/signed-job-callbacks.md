---
"@devultur/self-host": minor
---

Sign a job's `callbackUrl` requests with the job's webhook secret.

When a transcode or captions job has a webhook (`config.webhooks` for its scope, or `MEDIA_WEBHOOK_SECRET`), each
event sent to its `callbackUrl` carries the Standard Webhooks headers, signed with the secrets of that webhook as they
are when the event is sent. The bearer doesn't change (`webhookCredential`, else `runnerCredential`): a plugin that sets
`webhookCredential: ""` leaves the signature as the callback's only credential. Without a webhook, callbacks are sent
as before.
