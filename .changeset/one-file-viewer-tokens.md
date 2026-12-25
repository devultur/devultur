---
"@devultur/core": minor
"@devultur/server": minor
"@devultur/self-host": minor
"@devultur/convex": minor
---

Viewer tokens for one media. `issueToken(userId, { key })` and `POST /v1/token` with a `key` give a token that opens only that media: a video with its playlist, segments, HLS key, poster, storyboard and captions, an image with its transforms, or one `asset/` file. A public media needs no token, so its key gets `400 invalid_key`. In Convex, the exposed `issueViewerToken` takes `key` too, so your guard decides on that file and `tokenArgs={{ key }}` works; the component's own also takes `expiresIn`, for your server only.

Update the Worker first: one from before this version ignores `key`, and `issueToken` then throws `token_key_unsupported` instead of returning a token that opens everything.

Plugins: `issueCredential` gets the media in `path` for a viewer token too. A `res` claim still limits the token, whatever `key` the request asks for, and it can name one exact path by ending in `$`. A plugin that reads `res` itself uses the new `resourceCovers`, the rule the delivery gate follows.
