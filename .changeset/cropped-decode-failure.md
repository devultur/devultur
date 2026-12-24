---
"@devultur/self-host": patch
---

A video that can't be decoded now fails with `unsupported_codec` (not retriable) also with presets that crop. Before, it was reported as an `internal` failure worth another try, which failed the same way every time. A full disk is reported as such with every version of ffmpeg, not as a problem with the file.
