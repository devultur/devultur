---
"@devultur/self-host": patch
---

A transcode job's webhook scope travels signed in its job ticket, which the runner echoes on every callback, instead
of a KV record per video. Every event of the job (`transcode.started` and `progress` as well as `complete`) reaches the
launching scope's webhook, with no dependence on a KV write reaching the callback's location in time. Another job of
the same video id can't redirect them, either. A job launched by an earlier Worker still finds the scope that Worker
kept in KV.
