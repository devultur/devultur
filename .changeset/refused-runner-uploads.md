---
"@devultur/self-host": patch
---

A transcode no longer reports itself complete with an output missing or cut. The runner ignored a refused playlist, MP4, storyboard, poster or thumbnail and sent `transcode.complete`, and with `deleteOriginalOnSuccess` the Worker then deleted the original: the video was left with no outputs and no source. The same happened when the disk filled up during an HLS encode, which ffmpeg doesn't report. Every upload is now retried, also when the connection drops, and one that is still refused ends the job with `transcode.failed` (`reason: "internal"`, `retriable: true`), which keeps the original.

Failures are also reported for what they are:

- A source the Worker refuses to serve is asked for again, and reported as `internal` and retriable instead of `invalid_input`.
- An ffmpeg that ran out of memory or disk, or that the host stopped, is `internal` and retriable instead of `unsupported_codec`.
- On Cloudflare Containers, some ffmpeg errors sent a second `transcode.failed` that contradicted the first. Now there is one.

A progress event that doesn't get through, or that nobody answers, no longer stops the job. The two that take the video out of the queue and tell its length are sent again.
