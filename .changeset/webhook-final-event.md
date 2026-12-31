---
"@devultur/self-host": patch
---

A webhook event of a transcode keeps the same `id` when the runner reports it again, so an app that ignores repeated ids handles the end of a job once. Events of a request that `WEBHOOK_QUEUE` refuses are tried again and, if it's still down, up to 10 are delivered directly and the rest are recorded as dropped. `sendMediaEvents` takes `plugins` to do the same.
