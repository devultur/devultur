---
"@devultur/convex": patch
---

The providers issue a new viewer token whenever `tokenArgs` change, also on the way back to earlier ones. Before, going back after a failed issuance could show the first token again and never renew it. Another `issueViewerToken` action also drops the token of the previous one.

A press on `<DownloadLink>` (and `<DocumentLink>` or `<AttachmentCard>`) before the viewer token is there waits for it, instead of failing with a 401. When the token can't be issued, `onDownloadError` gets `token_unavailable`.
