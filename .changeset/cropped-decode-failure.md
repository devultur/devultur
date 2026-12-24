---
"@devultur/self-host": patch
---

A video that can't be decoded now fails with `unsupported_codec` (not retriable) also with presets that crop. Before, it was reported as an `internal` failure worth another try, which failed the same way every time.
