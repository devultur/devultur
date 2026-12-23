---
"@devultur/self-host": minor
---

Plugins can set `cacheScope` in the request state: it keeps the cached copies of a request apart from those of other requests with the same URL. The edge cache and the images that Cloudflare makes go by URL, so a Worker whose `storagePrefix` depends on the credential, and not only on the host, could answer one tenant with the file that another one has at the same path. Set it in that case. Nothing changes for a Worker with one tenant, or with a host for each.
