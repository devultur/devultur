---
"@devultur/self-host": patch
---

Let a transcode of more than an hour read its original until the end. The runner's download token lasted one hour, so a
very large private video failed at the poster, and one that waited longer than that in a runner's queue failed at once.
The token now lasts as long as the job (24 hours) and only reads the original of its own video; before, it read any
private file under the same storage prefix.
