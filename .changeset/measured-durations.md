---
"@devultur/self-host": patch
---

A transcode now reports what its source really lasts. The runner took the length from the file's header, which some files leave out and others get wrong:

- A recording without a length, as browsers make them with `MediaRecorder`, couldn't be transcoded: it was encoded whole and then failed, because its events weren't valid JSON. Now it works like any other.
- Several recordings joined in one file, or a file whose header was edited, reported less than what was encoded. Now `transcode.started` and `transcode.complete` say what the video lasts.

The runner measures it by reading the file's packets, which takes a few seconds for a video of several hours. A source that is streamed instead of downloaded starts with the header's length and ends with what was encoded.

When a streamed source stops arriving halfway, ffmpeg takes it for the end of the video. That transcode ended with `transcode.complete` and the rest of the video missing, and with `deleteOriginalOnSuccess` the original was deleted. Now it ends with `transcode.failed` (`reason: "internal"`, `retriable: true`).
