---
"@devultur/self-host": patch
---

A transcode now reports what its source really lasts. The runner took the length from the file's header, which some files leave out and others get wrong:

- A recording without a length, as browsers make them with `MediaRecorder`, couldn't be transcoded: it was encoded whole and then failed, because its events weren't valid JSON. Now it works like any other.
- Several recordings joined in one file, or a file whose header was edited, reported less than what was encoded. Now `transcode.started` and `transcode.complete` say what the video lasts.

The runner measures it by reading the file's packets, which takes a few seconds for a video of several hours. A source that is streamed instead of downloaded starts with the header's length and ends with what was encoded.

A streamed source that fails halfway no longer ends in a transcode that looks complete. ffmpeg takes a source that stops arriving for the end of the video, so the transcode ended with `transcode.complete` and the rest of the video missing, and with `deleteOriginalOnSuccess` the original was deleted. Now it ends with `transcode.failed` (`reason: "internal"`, `retriable: true`). And a single 5xx or 429 while the source was read could leave out the highest rendition, the audio or part of the video. Now the runner asks again.

It also recovers from more on its own: a download that is cut goes on where it was instead of starting over, and a source that goes silent for a minute is asked for again instead of holding the job forever.
