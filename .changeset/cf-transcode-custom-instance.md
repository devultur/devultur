---
"@devultur/self-host": minor
---

`CF_TRANSCODE_INSTANCE` takes a custom instance size besides the predefined types, as JSON with Cloudflare's field names: `{"vcpu":4,"memoryMib":4096,"diskMb":20000}`. Memory is billed while the container is up, and `standard-4` provisions 12 GiB when a 4K ladder peaks at about 2.6 GiB, so 4 vCPU with 4 GiB costs less for the same speed. An invalid value answers `500` instead of launching.
