---
"@devultur/self-host": patch
---

Security: `POST /v1/transcode` refuses a media id with anything but letters, numbers, `.`, `-` and `_`, with a 400 `invalid_key`. The id goes into the shell script that the runner executes, so whoever could upload to a key of their choice and transcode it could run commands there. Upgrade if you give API keys to people you don't trust with your runner.

The large outputs of a video whose id has `.` or `_` upload now: they answered a 404.
