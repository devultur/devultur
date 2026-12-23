---
"@devultur/self-host": patch
---

Keep an original that was uploaded again while its video was being transcoded. With `deleteOriginalOnSuccess`, the
earlier run deleted the new original when it completed, before the new run could read it.
