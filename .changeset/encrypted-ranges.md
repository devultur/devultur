---
"@devultur/core": patch
"@devultur/self-host": patch
---

A `Range` of an encrypted file can now be of any size. The Worker loaded the whole range in memory to decrypt it, and video players ask for everything from a byte on (`bytes=0-`), so a private video or file that didn't fit in the Worker's 128 MB failed to play or to resume. So did a transcode that streams its source. Now a range is decrypted as it goes out, and its first byte arrives sooner.

An encrypted file downloaded whole also has its `Content-Length`, so a browser shows how much is left. And if R2 stops in the middle of one, the download is cut. It used to end as if the file were whole.

Decrypting takes CPU time, around 15 ms per MB in our tests. If you encrypt files of more than 1 GB, raise [`limits.cpu_ms`](https://developers.cloudflare.com/workers/wrangler/configuration/#limits) in your Worker, whose default of 30 seconds a large download can reach.
