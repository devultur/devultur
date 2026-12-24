---
"@devultur/convex": patch
---

A video that is being served, or that an earlier launch is still transcoding, keeps its state when the Worker refuses to transcode it again: `processVideo` throws the Worker's error, and the record is no longer marked as failed. A video that was never transcoded is still marked as failed.
