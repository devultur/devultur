---
"@devultur/self-host": patch
---

Tokens accept any letter in their claims. A `userId` like `Łukasz` made `POST /v1/token` fail with 500, and so did a transcode of a video whose key has letters outside Latin-1. With accents like the ones in `José` the token was issued, but its `userId` came back changed; a video with them in its id was transcoded and never reported as completed.
