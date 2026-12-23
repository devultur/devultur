---
"@devultur/self-host": patch
---

A transcode no longer reports itself complete when the Worker refused one of its outputs. The runner ignored a refused playlist, MP4, storyboard, poster or thumbnail and sent `transcode.complete`, and with `deleteOriginalOnSuccess` the Worker then deleted the original: the video was left with no outputs and no source. Every upload is now retried, and one that is still refused ends the job with `transcode.failed` (`reason: "internal"`, `retriable: true`), which keeps the original.

A source the Worker didn't serve is also retried, and reported as `internal` and retriable instead of `invalid_input`. A progress event that doesn't get through no longer stops the job.
