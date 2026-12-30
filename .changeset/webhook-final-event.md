---
"@devultur/self-host": patch
---

A webhook event of a transcode keeps the same `id` when the runner reports it again, so an app that ignores repeated ids handles the end of a job once. Events that `WEBHOOK_QUEUE` refuses are tried again and, if it's still down, delivered directly instead of being lost.
