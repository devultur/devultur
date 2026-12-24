---
"@devultur/self-host": patch
---

A public playlist or storyboard only names its files with the `?token=` of the request if it's a valid viewer token. Any other credential in `Authorization`, like an API key that wasn't needed, was copied into them.
