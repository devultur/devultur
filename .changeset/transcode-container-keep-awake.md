---
"@devultur/self-host": patch
---

The `cloudflare` transcode runner no longer loses jobs longer than a minute or two. The runtime evicted the idle `TranscodeContainer` Durable Object, and the container with it, mid-encode and without any event, so the video stayed `transcoding`. An alarm now keeps the object awake, a minute at a time, until the container exits.
