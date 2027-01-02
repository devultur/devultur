---
"@devultur/self-host": minor
---

Each transcode names its HLS files after itself (`720p_<run>_000.ts`, `720p_<run>.m3u8`), so converting a video again never writes over the files that are playing. The large MP4s are sent first and only replace the earlier ones at the end, right before `playlist.m3u8`, which goes last. A transcode that fails before it publishes its MP4s leaves the earlier HLS and MP4s as they were. The poster, the thumbnail and the storyboard are replaced before that.

When a transcode completes, the HLS files and keys of the one published before it stay for whoever is watching, and the older ones are deleted. Those of a transcode that fails are deleted too: right away with the `cloudflare` runner, and with a later transcode, once two days went by, with the others. Nothing is deleted while the video is locked, and only files that a transcode writes are. `playlist.m3u8` and the MP4s keep their names.

The `playlist.m3u8` of a public video is now served with `public, max-age=60` instead of a year, so a video that is converted again reaches the browsers that open it from now on. Copies kept before this version last as long as they did, and play the earlier video.

A transcode starts with empty folders, so on a machine that runs several (`RUNNER_MODE=local`) it never sends the files of another one.
