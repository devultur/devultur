---
"@devultur/self-host": patch
---

HLS renditions and MP4s now stop at 60 frames per second. A slow-motion source (120 or 240 fps) kept its rate, so the encode did two to four times the work, and the output went over the H.264 level that the master playlist declares, which a player may refuse. A source at 60 fps or less keeps its own rate.
