---
"@devultur/self-host": patch
---

A transcode uploads its playlists and `storyboard.vtt` after everything they name, and the master last. Converting a video again and failing on the way no longer leaves the earlier one with a playlist that names missing segments.

A large output uploaded by parts no longer goes on with the session that a dead job left. If the new file had another size, its parts were refused with `part_size_mismatch` for up to a day.
