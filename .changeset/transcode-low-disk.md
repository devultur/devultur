---
"@devultur/self-host": minor
---

The transcode runner works on small disks. When the source doesn't fit twice in the free space of `/tmp`, ffmpeg reads it from the worker over HTTP (Range requests, the download token in a header, reconnects on network errors) instead of downloading it first. HLS segments are uploaded and deleted while the encode runs (`-hls_flags temp_file`, so a segment on disk is always complete) instead of all at the end, and the master playlist takes the bandwidth of those segments from the sizes recorded at upload. A runner with a 20 GB disk can now transcode sources larger than its disk. `TRANSCODE_STREAM_ABOVE_BYTES` (optional Worker var) streams every source above that size.
