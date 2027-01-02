---
"@devultur/self-host": minor
---

Each transcode names its HLS files after itself (`720p_<run>_000.ts`, `720p_<run>.m3u8`), so converting a video again never writes over the files that are playing. Large MP4s go up first and only replace the earlier ones at the end, and `playlist.m3u8` goes last. A transcode that fails before that leaves the earlier HLS and MP4s as they were.

When a transcode completes, the HLS files and keys of the one before it stay for whoever is watching, and the older ones are deleted, unless the video is locked. `playlist.m3u8` and the names of the MP4s don't change.

The `playlist.m3u8` of a public video is now served with `public, max-age=60, stale-while-revalidate=86400` instead of being kept for a year, so a video that was converted again reaches the browsers that had seen it.
