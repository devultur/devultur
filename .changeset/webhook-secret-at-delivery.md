---
"@devultur/self-host": minor
---

A webhook set per request can leave its `secret` out. The request state then holds only its `scope`, `url` and
`events`. The secret comes from the plugin's `resolveWebhookTarget`, and only when a delivery (queued or direct) or a
job callback is signed. The `env` and `config` scopes still need theirs inline. A direct delivery whose scope resolves
to no secret is logged as `undeliverable` and not sent.
