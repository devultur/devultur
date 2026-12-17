---
"@devultur/self-host": patch
---

The runner script retries `transcode.failed` like `transcode.complete` (5 retries on connection errors and
408/429/5xx). A failure reported during a blip used to be lost, leaving the video in "transcoding" for good.
