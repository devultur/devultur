---
"@devultur/react": patch
---

Fix the URLs of `useVideoProcessing`. For the keys that uploads return (`private/video/{id}/raw/…`), `playlistUrl`,
`thumbnailUrl` and `vttUrls` pointed to a video called "video". They now point to the outputs of that video, in its own
visibility. `MediaRouterLike`, the client the hook takes, is now exported, and its page shows how to write one.
