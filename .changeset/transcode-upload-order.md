---
"@devultur/self-host": patch
---

A transcode uploads each playlist and `storyboard.vtt` after every file they name. Converting a video again and failing on the way no longer leaves the earlier one with a playlist that names missing segments. Without HLS encryption, the earlier playlists also stay until everything else is up.

A large output uploaded by parts no longer goes on with a session that a dead job left for a file of another size, or with another credential. Its parts were refused with `part_size_mismatch` for up to a day. A small output doesn't take the security and expiration of such a session either.
