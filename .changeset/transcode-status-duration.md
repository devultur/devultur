---
"@devultur/self-host": patch
---

`GET /v1/transcode/:jobId` answers the `duration` as soon as it answers `completed`. It could be `null` for up to a minute for whoever was polling.
