---
"@devultur/self-host": minor
---

Renditions and MP4s are encoded with the x264 `faster` preset instead of `fast`. On a 5-minute 1080p live-action source this took about 25% less CPU, and the output came out about 8% smaller at the same CRF with nearly the same quality (SSIM 0.9874 against 0.9880). Every runner gets the saving.
