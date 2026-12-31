---
"@devultur/self-host": patch
---

Convert a replaced video while its earlier transcode is still running (Cloudflare Containers).

- Another original with the same id, or another preset, now replaces the transcode in progress. Before, `POST /v1/transcode` answered 200 and the new request was dropped. The same request still keeps the run in progress.
- A transcode asked for from the webhook of a failed one starts, instead of being taken for the one that is ending.
- A container that crashes after its Durable Object restarted is reported as `transcode.failed`. Before, the video stayed in progress.
- The end of an earlier run no longer changes the status of the job launched after it.

A Worker that wraps the `TRANSCODE_CONTAINER` binding should pass the new `ended` method on. Without it, a transcode asked for from the webhook of a failed one is still taken for the one that is ending.
