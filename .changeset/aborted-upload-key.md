---
"@devultur/self-host": patch
---

- A transcode's end that the runner reports again keeps the `occurredAt` of its first report, so it no longer looks newer than a transcode started in the meantime.
- Aborting an encrypted multipart upload also deletes its encryption key. If the upload completed at the same moment, the key stays, because the file needs it.
