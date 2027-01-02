---
"@devultur/self-host": patch
---

A transcode uploads each playlist after every segment it names, and the master last. Converting a video again and failing on the way no longer leaves a playlist that names segments that never arrived.

A large output uploaded by parts no longer goes on with the session that a dead job left, unless the size, the credential and the encryption are the same. With another size, its parts were refused with `part_size_mismatch` for up to a day. With encryption turned on in between, the output was stored unencrypted. A small output doesn't take the security and expiration of such a session either.
