---
"@devultur/self-host": patch
---

A viewer token always expires. `POST /v1/token` added `expiresIn` to the clock as it came, so a text like `"3600"` gave a token whose expiry was never checked: it now gets `400 invalid_expires_in`. The delivery gate and `verifyViewerToken` also reject a signed token without a numeric `exp`.

If your backend sent `expiresIn` as text, send a number and issue those tokens again: the ones it already has stop working.
