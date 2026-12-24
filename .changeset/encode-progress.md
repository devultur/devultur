---
"@devultur/self-host": patch
---

`transcode.progress` reports the encoding percentage again for videos with a storyboard, which is the default. ffmpeg says nothing of its progress until every output has a frame, and the storyboard's first one comes out when its sheet is full: in most videos, at the end. The percentage stayed at 0 for the whole encode. Now it comes from the time of each encoded frame (ffmpeg 6.0 or later).
