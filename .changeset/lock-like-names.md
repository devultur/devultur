---
"@devultur/self-host": patch
---

Deleting a prefix with a known `root` no longer leaves behind files whose own name ends in `__lock` or `__lock-audit`, like `private/asset/front__lock`. They were taken for lock records, so `readObjectLock` and `retainedSummary` now see them too.
