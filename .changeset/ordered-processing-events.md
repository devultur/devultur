---
"@devultur/convex": patch
---

A transcode or captions event that arrives after a newer one of its kind is ignored: a retried `transcode.failed` no longer undoes a later `transcode.complete`. It compares events sent through the Worker's webhook, so the webhook has to take both types; a job's bare `callbackUrl` event doesn't say when it happened and is applied as it comes. A completed transcode also clears the error of an earlier failure.
