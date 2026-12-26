---
"@devultur/convex": patch
---

The providers issue a new viewer token whenever `tokenArgs` change, also on the way back to earlier ones. Before, going back after a failed issuance could show the first token again and never renew it. Another `issueViewerToken` action also drops the token of the previous one.

A press on `<DownloadLink>` (and `<DocumentLink>` or `<AttachmentCard>`) before the viewer token is there waits for it, instead of failing with a 401. When the token can't be issued, `<DownloadLink onDownloadError>` gets `token_unavailable`, and the next press asks for the token again. Before, it needed `retryToken()`.

A viewer token refused because it expired is replaced once, like one of another session. That happens after a failed renewal, or when the computer slept through it. Before, private media failed with a 401 until `retryToken()` or a reload.

`<DownloadLink onDownloadError>` also gets `http_error`, without a `status`, when the connection is lost. Before, nothing was reported. `getCaptionsText` no longer changes when its token is replaced, so an effect that depends on it doesn't fetch the captions again. Without a token it rejects with `token_unavailable`, and once an issuance failed it no longer asks for one: `retryToken()` does.
