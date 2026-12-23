---
"@devultur/core": patch
"@devultur/self-host": patch
---

A `Range` of an encrypted file can now be of any size. The Worker loaded the whole range in memory to decrypt it, and video players ask for everything from a byte on (`bytes=0-`), so a private video or file that didn't fit in the Worker's 128 MB failed to play or to resume. So did a transcode that streams its source. Now a range is decrypted as it goes out, and its first byte arrives sooner.

An encrypted file downloaded whole also has its `Content-Length`, so a browser shows how much is left.
