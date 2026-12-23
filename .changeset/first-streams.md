---
"@devultur/self-host": patch
---

HLS renditions now carry the first video and the first audio of the source, as the MP4s already did. Until now every stream of the source was encoded again in each rendition: cover images, a second video, or audio tracks that players don't show. A cover image isn't taken for the first video either, in the files that have it before the video.

A source with a second audio track that ffmpeg can't decode, like the spatial audio that some phones record next to the normal one, failed with `unsupported_codec`. Now it's transcoded with the first track.
