---
"@devultur/core": minor
"@devultur/self-host": patch
"@devultur/convex": patch
---

A transcode event that comes late can't undo a newer one in three more cases.

- The Worker no longer passes on the failure of a run that started before the video's transcode completed, like the crash notice of a container that had already finished.
- The Convex component ignores transcode and captions events from before the record was created (a video deleted and uploaded again with the same id), except a `transcode.complete`.
- `handleWebhook` in `@devultur/core` takes `ordersProcessingEvents: true` to ignore a transcode or captions event older than the last one it applied. It stores four more fields in your record, so it's off by default.

A queued webhook event whose scope a plugin can't resolve (its database is down) waits as after a failed attempt. It used to retry the whole batch at once, and could end in the dead-letter queue within a minute.
