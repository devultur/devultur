# @devultur/self-host

## 1.18.1

### Patch Changes

- [#169](https://github.com/devultur/devultur/pull/169) [`bd3b86d`](https://github.com/devultur/devultur/commit/bd3b86d2ce026ee8aafa8afe7fec493c3d3706ad) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcode uploads each playlist after every segment it names, and the master last. Converting a video again and failing on the way no longer leaves a playlist that names segments that never arrived.

  A large output uploaded by parts no longer goes on with the session that a dead job left, unless the size, the credential and the encryption are the same. With another size, its parts were refused with `part_size_mismatch` for up to a day. With encryption turned on in between, the output was stored unencrypted. A small output doesn't take the security and expiration of such a session either.

- Updated dependencies []:
  - @devultur/core@1.18.1

## 1.18.0

### Minor Changes

- [#167](https://github.com/devultur/devultur/pull/167) [`a07428d`](https://github.com/devultur/devultur/commit/a07428dffdb0821aca90e6c72d09f3f922e16e52) Thanks [@demarchenac](https://github.com/demarchenac)! - The runner tells the Worker how big the source is when a transcode starts (`width` and `height`, as the video is shown), so a plugin knows which renditions will come out. The app's webhook doesn't receive it.

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.0

## 1.17.3

### Patch Changes

- [#162](https://github.com/devultur/devultur/pull/162) [`7abe874`](https://github.com/devultur/devultur/commit/7abe87417dd924698917140358ed92994bf4e62f) Thanks [@demarchenac](https://github.com/demarchenac)! - - A transcode's end that the runner reports again keeps the `occurredAt` of its first report, so it no longer looks newer than a transcode started in the meantime.

  - Aborting an encrypted multipart upload also deletes its encryption key. If the upload completed at the same moment, the key stays, because the file needs it.

- [#161](https://github.com/devultur/devultur/pull/161) [`9f3b667`](https://github.com/devultur/devultur/commit/9f3b667949b0a1482498e854c96ad9d04b4783c3) Thanks [@demarchenac](https://github.com/demarchenac)! - Convert a replaced video while its earlier transcode is still running (Cloudflare Containers).

  - Another original with the same id, or another preset, now replaces the transcode in progress. Before, `POST /v1/transcode` answered 200 and the new request was dropped. The same request still keeps the run in progress.
  - A transcode asked for from the webhook of a failed one starts, instead of being taken for the one that is ending.
  - A container that crashes after its Durable Object restarted is reported as `transcode.failed`. Before, the video stayed in progress.
  - The end of an earlier run no longer changes the status of the job launched after it.

  A Worker that wraps the `TRANSCODE_CONTAINER` binding should pass the new `ended` method on. Without it, a transcode asked for from the webhook of a failed one is still taken for the one that is ending.

- Updated dependencies []:
  - @devultur/core@1.17.3

## 1.17.2

### Patch Changes

- [#156](https://github.com/devultur/devultur/pull/156) [`d7237d4`](https://github.com/devultur/devultur/commit/d7237d4ddc8e86d889fbffa27ff04529fb67af31) Thanks [@demarchenac](https://github.com/demarchenac)! - A download link gets its use back when the Worker fails to read the file, so a single-use link still works when its reader tries again.

- [#157](https://github.com/devultur/devultur/pull/157) [`f4e1936`](https://github.com/devultur/devultur/commit/f4e19366eeeae343da76a242193099685e177dee) Thanks [@demarchenac](https://github.com/demarchenac)! - A webhook event of a transcode keeps the same `id` when the runner reports it again, so an app that ignores repeated ids handles the end of a job once. Events of a request that `WEBHOOK_QUEUE` refuses are tried again and, if it's still down, up to 10 are delivered directly and the rest are recorded as dropped. `sendMediaEvents` takes `plugins` to do the same.

- Updated dependencies []:
  - @devultur/core@1.17.2

## 1.17.1

### Patch Changes

- [#154](https://github.com/devultur/devultur/pull/154) [`57bb930`](https://github.com/devultur/devultur/commit/57bb930842b035c9840443ac6af4a2a12323a1b0) Thanks [@demarchenac](https://github.com/demarchenac)! - Security: `POST /v1/transcode` refuses a media id with anything but letters, numbers, `.`, `-` and `_`, with a 400 `invalid_key`. The id goes into the shell script that the runner executes, so whoever could upload to a key of their choice and transcode it could run commands there. Upgrade if you give API keys to people you don't trust with your runner.

  The large outputs of a video whose id has `.` or `_` upload now: they answered a 404.

- Updated dependencies []:
  - @devultur/core@1.17.1

## 1.17.0

### Patch Changes

- Updated dependencies [[`0f71a56`](https://github.com/devultur/devultur/commit/0f71a56c39031eb7954fa1274b8df420c5bba630)]:
  - @devultur/core@1.17.0

## 1.16.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.16.0

## 1.15.1

### Patch Changes

- [#148](https://github.com/devultur/devultur/pull/148) [`c407b08`](https://github.com/devultur/devultur/commit/c407b086d723d2be790dea84d3c853fcd764a7e8) Thanks [@demarchenac](https://github.com/demarchenac)! - A viewer token always expires. `POST /v1/token` added `expiresIn` to the clock as it came, so a text like `"3600"` gave a token whose expiry was never checked: it now gets `400 invalid_expires_in`. The delivery gate and `verifyViewerToken` also reject a signed token without a numeric `exp`.

  If your backend sent `expiresIn` as text, send a number and issue those tokens again: the ones it already has stop working.

- Updated dependencies []:
  - @devultur/core@1.15.1

## 1.15.0

### Minor Changes

- [#146](https://github.com/devultur/devultur/pull/146) [`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59) Thanks [@demarchenac](https://github.com/demarchenac)! - Viewer tokens for one media. `issueToken(userId, { key })` and `POST /v1/token` with a `key` give a token that opens only that media: a video with its playlist, segments, HLS key, poster, storyboard and captions, an image with its transforms, or one `asset/` file. A public media needs no token, so its key gets `400 invalid_key`. In Convex, the exposed `issueViewerToken` takes `key` too, so your guard decides on that file and `tokenArgs={{ key }}` works; the component's own also takes `expiresIn`, for your server only.

  Update the Worker first: one from before this version ignores `key`, and `issueToken` then throws `token_key_unsupported` instead of returning a token that opens everything.

  Plugins: `issueCredential` gets the media in `path` for a viewer token too. A `res` claim still limits the token, whatever `key` the request asks for, and it can name one exact path by ending in `$`. A plugin that reads `res` itself uses the new `resourceCovers`, the rule the delivery gate follows.

### Patch Changes

- Updated dependencies [[`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59)]:
  - @devultur/core@1.15.0

## 1.14.1

### Patch Changes

- Updated dependencies [[`b1600a4`](https://github.com/devultur/devultur/commit/b1600a4ba6e6d2c4a336fa98129cfc0f54093ca2)]:
  - @devultur/core@1.14.1

## 1.14.0

### Minor Changes

- [#141](https://github.com/devultur/devultur/pull/141) [`ca9e8e7`](https://github.com/devultur/devultur/commit/ca9e8e756b0d400f80c16be6b1ef963b8fc5a26f) Thanks [@demarchenac](https://github.com/demarchenac)! - Store an image optimized instead of the uploaded file. `uploadRules.image.optimize` (or `optimize` on one upload, or `upload.optimize` in the Convex config) takes `{ format: "webp" | "avif", maxWidth?, maxHeight?, quality? }`. The original is thrown away. SVG, GIF and animated images stay as they are, and so does a PNG or a JPEG that wouldn't get smaller. Images over 4 megapixels, AVIFs over about one and images in Display P3 need the Cloudflare Images binding (`IMAGES`).

  `uploadFile` in `@devultur/core` returns the size of what was stored, and `uploadFileWithProgress` resolves to the Worker's answer (null for a pre-signed URL).

  TypeScript: `uploadFileWithProgress` used to resolve to nothing. Code that declares its result as `Promise<void>` has to say `Promise<unknown>`, or await it.

  A single upload whose client leaves once every byte is sent is stored anyway.

### Patch Changes

- [#140](https://github.com/devultur/devultur/pull/140) [`ca5f566`](https://github.com/devultur/devultur/commit/ca5f566c31cc0357e329dcc45f62f2e9428eeba1) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcode event that comes late can't undo a newer one in three more cases.

  - The Worker no longer passes on the crash notice of a run that had already completed, or of one launched before it.
  - The Convex component ignores transcode and captions events from before the record was created (a video deleted and uploaded again with the same id), except a `transcode.complete`.
  - `handleWebhook` in `@devultur/core` takes `ordersProcessingEvents: true` to ignore a transcode or captions event older than the last one it applied. It stores four more fields in your record, so it's off by default.

  A queued webhook event whose scope a plugin can't resolve (its database is down) waits as after a failed attempt. It used to retry the whole batch at once, and could end in the dead-letter queue within a minute.

- Updated dependencies [[`ca5f566`](https://github.com/devultur/devultur/commit/ca5f566c31cc0357e329dcc45f62f2e9428eeba1), [`ca9e8e7`](https://github.com/devultur/devultur/commit/ca9e8e756b0d400f80c16be6b1ef963b8fc5a26f)]:
  - @devultur/core@1.14.0

## 1.13.0

### Minor Changes

- [#136](https://github.com/devultur/devultur/pull/136) [`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0) Thanks [@demarchenac](https://github.com/demarchenac)! - Know what happened to a download link. `createDownloadLink` takes `metadata` (who the link is for), and a webhook that lists them gets `download.started`, `download.finished` (with `isComplete` and `bytesSent`) and `download.rejected`. In Convex, `registerDevulturWebhook` runs your `onDownload` mutation once per event; the component's own route acknowledges them.

  TypeScript: `WebhookEvent` has three more types. Code that finds the last type by elimination (`if (event.type === "media.deleted") … else …`) has to name it.

  Update `@devultur/convex` before you list these events for a webhook that points at the component's route: earlier versions answer `400` to them. In general, update it before the Worker: `onDownload` refuses a `reason` it doesn't know.

- [#137](https://github.com/devultur/devultur/pull/137) [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51) Thanks [@demarchenac](https://github.com/demarchenac)! - Make sure that a file is encrypted at rest. `requireEncryption` on `uploadAsset`, `uploadLargeFile`, `uploadFile`, `createUploadUrl` and `uploads.createToken` refuses the upload with `412 encryption_required`, before any byte is sent, when the file wouldn't be encrypted. `files.head(key)` now says whether the stored file is `encrypted`. Code that builds a `FileHead` itself, such as a typed mock, needs the new field.

### Patch Changes

- Updated dependencies [[`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0), [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51)]:
  - @devultur/core@1.13.0

## 1.12.1

### Patch Changes

- [#129](https://github.com/devultur/devultur/pull/129) [`3e8b983`](https://github.com/devultur/devultur/commit/3e8b983ed508759115afd5f4823eeb841abadd39) Thanks [@demarchenac](https://github.com/demarchenac)! - A video that can't be decoded now fails with `unsupported_codec` (not retriable) also with presets that crop. Before, it was reported as an `internal` failure worth another try, which failed the same way every time. A full disk is reported as such with every version of ffmpeg, not as a problem with the file.

- [#130](https://github.com/devultur/devultur/pull/130) [`af44449`](https://github.com/devultur/devultur/commit/af444498a99381db9ce226d14fbbe24de474ddb0) Thanks [@demarchenac](https://github.com/demarchenac)! - `transcode.progress` reports the encoding percentage again for videos with a storyboard, which is the default. ffmpeg says nothing of its progress until every output has a frame, and the storyboard's first one comes out when its sheet is full: in most videos, at the end. The percentage stayed at 0 for the whole encode. Now it comes from the time of each encoded frame (ffmpeg 6.0 or later).

- Updated dependencies []:
  - @devultur/core@1.12.1

## 1.12.0

### Minor Changes

- [#125](https://github.com/devultur/devultur/pull/125) [`70d9049`](https://github.com/devultur/devultur/commit/70d9049df4bbda72811657d7b6e2319e68d5c9ee) Thanks [@demarchenac](https://github.com/demarchenac)! - Plugins can set `cacheScope` in the request state: it keeps the cached copies of a request apart from those of other requests with the same URL. The edge cache and the images that Cloudflare makes go by URL, so a Worker whose `storagePrefix` depends on the credential, and not only on the host, could answer one tenant with the file that another one has at the same path. Set it in that case. Nothing changes for a Worker with one tenant, or with a host for each.

### Patch Changes

- [#125](https://github.com/devultur/devultur/pull/125) [`70d9049`](https://github.com/devultur/devultur/commit/70d9049df4bbda72811657d7b6e2319e68d5c9ee) Thanks [@demarchenac](https://github.com/demarchenac)! - A public playlist or storyboard only names its files with the `?token=` of the request if it's a valid viewer token. Any other credential in `Authorization`, like an API key that wasn't needed, was copied into them.

- [#126](https://github.com/devultur/devultur/pull/126) [`0318490`](https://github.com/devultur/devultur/commit/03184907d7cf99e546f46cbafe9151b1891fcdd7) Thanks [@demarchenac](https://github.com/demarchenac)! - Tokens accept any letter in their claims. A `userId` like `Łukasz` made `POST /v1/token` fail with 500, and so did a transcode of a video whose key has letters outside Latin-1. With accents like the ones in `José` the token was issued, but its `userId` came back changed; a video with them in its id was transcoded and never reported as completed.

- Updated dependencies []:
  - @devultur/core@1.12.0

## 1.11.2

### Patch Changes

- [#123](https://github.com/devultur/devultur/pull/123) [`55ff8d4`](https://github.com/devultur/devultur/commit/55ff8d445e6859160090ce80dac056739d48c916) Thanks [@demarchenac](https://github.com/demarchenac)! - `GET /v1/transcode/:jobId` answers the `duration` as soon as it answers `completed`. It could be `null` for up to a minute for whoever was polling. After a video is transcoded again, it's the last one's. `POST /v1/captions` finds it right away too.

- Updated dependencies []:
  - @devultur/core@1.11.2

## 1.11.1

### Patch Changes

- [#122](https://github.com/devultur/devultur/pull/122) [`0818749`](https://github.com/devultur/devultur/commit/08187497d641e8e9e390ceddda3e2f623fa7912f) Thanks [@demarchenac](https://github.com/demarchenac)! - A `Range` of an encrypted file can now be of any size. The Worker loaded the whole range in memory to decrypt it, and video players ask for everything from a byte on (`bytes=0-`), so a private video or file that didn't fit in the Worker's 128 MB failed to play or to resume. So did a transcode that streams its source. Now a range is decrypted as it goes out, and its first byte arrives sooner.

  An encrypted file downloaded whole also has its `Content-Length`, so a browser shows how much is left. And if R2 stops in the middle of one, the download is cut. It used to end as if the file were whole.

  Decrypting takes CPU time, around 15 ms per MB in our tests. If you encrypt files of more than 1 GB, raise [`limits.cpu_ms`](https://developers.cloudflare.com/workers/wrangler/configuration/#limits) in your Worker, whose default of 30 seconds a large download can reach.

- [#120](https://github.com/devultur/devultur/pull/120) [`7d2cc3e`](https://github.com/devultur/devultur/commit/7d2cc3e732a1a1d0aec758a1543650a186f18d66) Thanks [@demarchenac](https://github.com/demarchenac)! - HLS renditions now carry the first video and the first audio of the source, as the MP4s already did. Until now every stream of the source was encoded again in each rendition: cover images, a second video, or audio tracks that players don't show. A cover image isn't taken for the first video either, in the files that have it before the video.

  A source with a second audio track that ffmpeg can't decode, like the spatial audio that some phones record next to the normal one, failed with `unsupported_codec`. Now it's transcoded with the first track.

- [#121](https://github.com/devultur/devultur/pull/121) [`5bf5c3a`](https://github.com/devultur/devultur/commit/5bf5c3abc47addcc4ea46b8c426dfaed9decb164) Thanks [@demarchenac](https://github.com/demarchenac)! - HLS renditions and MP4s now stop at 60 frames per second. A slow-motion source (120 or 240 fps) kept its rate, so the encode did two to four times the work, and the output went over the H.264 level that the master playlist declares, which a player may refuse. A source at 60 fps or less keeps its own rate.

- [#120](https://github.com/devultur/devultur/pull/120) [`7d2cc3e`](https://github.com/devultur/devultur/commit/7d2cc3e732a1a1d0aec758a1543650a186f18d66) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcode now reports what its source really lasts. The runner took the length from the file's header, which some files leave out and others get wrong:

  - A recording without a length, as browsers make them with `MediaRecorder`, couldn't be transcoded: it was encoded whole and then failed, because its events weren't valid JSON. Now it works like any other.
  - Several recordings joined in one file, or a file whose header was edited, reported less than what was encoded. Now `transcode.started` and `transcode.complete` say what the video lasts.

  The runner measures it by reading the file's packets, which takes a few seconds for a video of several hours. A source that is streamed instead of downloaded starts with the header's length and ends with what was encoded.

  A streamed source that fails halfway no longer ends in a transcode that looks complete. ffmpeg takes a source that stops arriving for the end of the video, so the transcode ended with `transcode.complete` and the rest of the video missing, and with `deleteOriginalOnSuccess` the original was deleted. Now it ends with `transcode.failed` (`reason: "internal"`, `retriable: true`). And a single 5xx or 429 while the source was read could leave out the highest rendition, the audio or part of the video. Now the runner asks again.

  It also recovers from more on its own: a download that is cut goes on where it was instead of starting over, and a source that goes silent for a minute is asked for again instead of holding the job forever.

- [#118](https://github.com/devultur/devultur/pull/118) [`384bddf`](https://github.com/devultur/devultur/commit/384bddf161e89560038cd5d1507301b78ac1ea3d) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcode no longer reports itself complete with an output missing or cut. The runner ignored a refused playlist, MP4, storyboard, poster or thumbnail and sent `transcode.complete`, and with `deleteOriginalOnSuccess` the Worker then deleted the original: the video was left with no outputs and no source. The same happened when the disk filled up during an HLS encode, which ffmpeg doesn't report. Every upload is now retried, also when the connection drops, and one that is still refused ends the job with `transcode.failed` (`reason: "internal"`, `retriable: true`), which keeps the original.

  Failures are also reported for what they are:

  - A source the Worker refuses to serve is asked for again, and reported as `internal` and retriable instead of `invalid_input`.
  - An ffmpeg that ran out of memory or disk, or that the host stopped, is `internal` and retriable instead of `unsupported_codec`.
  - On Cloudflare Containers, some ffmpeg errors sent a second `transcode.failed` that contradicted the first. Now there is one.

  A progress event that doesn't get through, or that nobody answers, no longer stops the job. The two that take the video out of the queue and tell its length are sent again.

- Updated dependencies [[`0818749`](https://github.com/devultur/devultur/commit/08187497d641e8e9e390ceddda3e2f623fa7912f)]:
  - @devultur/core@1.11.1

## 1.11.0

### Minor Changes

- [#113](https://github.com/devultur/devultur/pull/113) [`8a82c63`](https://github.com/devultur/devultur/commit/8a82c6377e3e9902925b333df96acc55fe7e9572) Thanks [@demarchenac](https://github.com/demarchenac)! - Limit the variants an image can have. Anyone who can load an image could generate a new variant for every size and
  quality, without end. An original now keeps about 300: past them, a new combination redirects to the original and the
  stored ones keep working. If your app asks for the exact size of each screen instead of a fixed set of widths, raise
  `IMAGE_TRANSFORMS_MAX_VARIANTS` before upgrading. The new `authorizeImageTransform` plugin hook decides on each variant
  before it's generated, for example to accept only the widths your pages use.

### Patch Changes

- [#116](https://github.com/devultur/devultur/pull/116) [`f4fbc90`](https://github.com/devultur/devultur/commit/f4fbc90496ab88705e9ff519087040a41e247a4d) Thanks [@demarchenac](https://github.com/demarchenac)! - Let a transcode of more than an hour read its original until the end. The runner's download token lasted one hour, so a
  very large private video failed at the poster, and one that waited longer than that in a runner's queue failed at once.
  The token now lasts as long as the job (24 hours) and only reads the files of its own video; before, it read any private
  file under the same storage prefix.

- [#116](https://github.com/devultur/devultur/pull/116) [`f4fbc90`](https://github.com/devultur/devultur/commit/f4fbc90496ab88705e9ff519087040a41e247a4d) Thanks [@demarchenac](https://github.com/demarchenac)! - Answer `401` instead of `500` to a viewer token whose signature isn't valid base64.

- [#116](https://github.com/devultur/devultur/pull/116) [`f4fbc90`](https://github.com/devultur/devultur/commit/f4fbc90496ab88705e9ff519087040a41e247a4d) Thanks [@demarchenac](https://github.com/demarchenac)! - Keep an original that was uploaded again while its video was being transcoded. With `deleteOriginalOnSuccess`, the
  earlier run deleted the new original when it completed, before the new run could read it.

- [#116](https://github.com/devultur/devultur/pull/116) [`f4fbc90`](https://github.com/devultur/devultur/commit/f4fbc90496ab88705e9ff519087040a41e247a4d) Thanks [@demarchenac](https://github.com/demarchenac)! - Refuse a transcode report (`POST /v1/webhooks/transcode`) that doesn't carry the signed ticket of its own job:
  `401 job_ticket_invalid`. Before, `TRANSCODE_WEBHOOK_SECRET` alone was enough to end the job of any video, which also
  deletes its original when the Worker doesn't keep originals. The transcode script has always sent the ticket, so jobs
  already running finish normally. Only a runner that reports by itself, without the script, has to send its `JOB_TICKET`
  variable in the `X-Devultur-Job` header. Changing `DELIVERY_SIGN_SECRET` invalidates the tickets of the jobs running then.

  `@devultur/convex` lists the new code, `job_ticket_invalid`: an app that writes its own labels for every error code has to
  add one for it.

  Plugins now get the job of every report in `getRouteResult(context).transcodeJob`. Before, only a completion had it, so a
  plugin couldn't tell whose transcode had failed.

- [#115](https://github.com/devultur/devultur/pull/115) [`0dec765`](https://github.com/devultur/devultur/commit/0dec7658397c777942e273399555776f1746f12c) Thanks [@demarchenac](https://github.com/demarchenac)! - Fix images that stopped loading for everyone after one visitor left. A new size is now made even if whoever asked for it
  leaves, because others may be waiting: for the master of a large original, or for their turn to encode when the bundler
  keeps the codecs as separate files (`wrangler deploy` inlines them). The runtime gives that work 30 seconds, so nobody
  waits longer than that for someone else's: Cloudflare Images makes their size.
- Updated dependencies []:
  - @devultur/core@1.11.0

## 1.10.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.10.1

## 1.10.0

### Patch Changes

- [#108](https://github.com/devultur/devultur/pull/108) [`a966084`](https://github.com/devultur/devultur/commit/a9660844156b179f7c0ca4197447fc7f2170a12f) Thanks [@demarchenac](https://github.com/demarchenac)! - Deleting a prefix with a known `root` no longer leaves behind files whose own name ends in `__lock` or `__lock-audit`, like `private/asset/front__lock`. They were taken for lock records, so `readObjectLock` and `retainedSummary` now see them too.

- Updated dependencies [[`f839cd2`](https://github.com/devultur/devultur/commit/f839cd2522d691e87b1c3b25513e31b7a594b2ae)]:
  - @devultur/core@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [[`e643662`](https://github.com/devultur/devultur/commit/e643662b35b0fe5064f18dd60a8967f348b03b23)]:
  - @devultur/core@1.9.0

## 1.8.1

### Patch Changes

- [#103](https://github.com/devultur/devultur/pull/103) [`aac0438`](https://github.com/devultur/devultur/commit/aac0438c84f90f20bbb579af5824d13e2548cec2) Thanks [@demarchenac](https://github.com/demarchenac)! - Classify audio and text uploads as files in the Worker and send a file hint from the SDK for compatibility with older Workers. Direct storage now accepts common audio formats by default. Explicit file allowlists still apply.

- Updated dependencies [[`aac0438`](https://github.com/devultur/devultur/commit/aac0438c84f90f20bbb579af5824d13e2548cec2)]:
  - @devultur/core@1.8.1

## 1.8.0

### Minor Changes

- [#83](https://github.com/devultur/devultur/pull/83) [`413b157`](https://github.com/devultur/devultur/commit/413b157b7eeb2d21e2841fd9e3e78142660547db) Thanks [@demarchenac](https://github.com/demarchenac)! - `onWebhookDelivery` plugin hook: it gets each record the webhook delivery log writes (delivered, retrying, failed,
  dead-lettered, undeliverable, dropped), with its event, both for direct deliveries and in `createWebhookConsumer({
plugins })`. Use it to keep a delivery history of your own or to alert. A hook that throws is logged and never affects
  delivery. `WebhookDelivery` and `OnWebhookDeliveryHook` are exported.

- [#82](https://github.com/devultur/devultur/pull/82) [`ae76ab7`](https://github.com/devultur/devultur/commit/ae76ab79fa1eef9fe563988ee20d33db21e94835) Thanks [@demarchenac](https://github.com/demarchenac)! - A webhook set per request can leave its `secret` out. The request state then holds only its `scope`, `url` and
  `events`. The secret comes from the plugin's `resolveWebhookTarget`, and only when a delivery (queued or direct) or a
  job callback is signed. The `env` and `config` scopes still need theirs inline. A direct delivery whose scope resolves
  to no secret is logged as `undeliverable` and not sent.

- [#84](https://github.com/devultur/devultur/pull/84) [`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66) Thanks [@demarchenac](https://github.com/demarchenac)! - A `webhook.test` event to check a webhook endpoint. `sendTestWebhook(context, { scope? })` from `@devultur/self-host`
  sends one right away (never queued, whatever `events` the webhook lists) and returns its delivery record, also handed to
  `onWebhookDelivery`. `isWebhookTestEvent` and `WEBHOOK_TEST_EVENT` come from `@devultur/core`; `handleWebhook` and the
  Convex component acknowledge the event and apply nothing.

### Patch Changes

- [#62](https://github.com/devultur/devultur/pull/62) [`db010e3`](https://github.com/devultur/devultur/commit/db010e325e0b86de4a52868efbbd3478e0c7358a) Thanks [@demarchenac](https://github.com/demarchenac)! - Reissue tokens that depend on legacy claim names. A job ticket carrying only the old `ctx` field for its plugin context is rejected by `verifyJobTicket`. The Worker no
  longer reads their claim names (`pid`, `ppx`, `pfx`, `vis`, `mxb`, `mxf`, `fttl`, `ctx`, `scopes`) as the current
  ones (`aud`, `res`, `visibility`, `max_bytes`, `max_files`, `file_ttl`, `context`, `scope`). `verifyViewerToken`, a
  public export, now refuses a token that carries `pid`, `ppx` or `scopes`, so it is never served without the storage
  prefix, path prefix or scopes it was bound to. Those three names are reserved: an `issueCredential` hook that adds one
  makes the request fail with an error that names the claim.

- [#81](https://github.com/devultur/devultur/pull/81) [`e685dd7`](https://github.com/devultur/devultur/commit/e685dd7ab8a806ced790b5c2f313c557e4dc5edc) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcode job's webhook scope travels signed in its job ticket, which the runner echoes on every callback, instead
  of a KV record per video. Every event of the job (`transcode.started` and `progress` as well as `complete`) reaches the
  launching scope's webhook, with no dependence on a KV write reaching the callback's location in time. Another job of
  the same video id can't redirect them, either. A job launched by an earlier Worker still finds the scope that Worker
  kept in KV.

- [#86](https://github.com/devultur/devultur/pull/86) [`82bee57`](https://github.com/devultur/devultur/commit/82bee57f39be01728f3d1a864827b02b49436294) Thanks [@demarchenac](https://github.com/demarchenac)! - The runner script retries `transcode.failed` like `transcode.complete` (5 retries on connection errors and
  408/429/5xx). A failure reported during a blip used to be lost, leaving the video in "transcoding" for good.
- Updated dependencies [[`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66)]:
  - @devultur/core@1.8.0

## 1.7.0

### Minor Changes

- [#79](https://github.com/devultur/devultur/pull/79) [`ef3ad79`](https://github.com/devultur/devultur/commit/ef3ad792edb450de23bab91a2d4084fc4d02108e) Thanks [@demarchenac](https://github.com/demarchenac)! - `CF_TRANSCODE_INSTANCE` takes a custom instance size besides the predefined types, as JSON with Cloudflare's field names: `{"vcpu":4,"memoryMib":4096,"diskMb":20000}`. Memory is billed while the container is up, and `standard-4` provisions 12 GiB when a 4K ladder peaks at about 2.6 GiB, so 4 vCPU with 4 GiB costs less for the same speed. An invalid value answers `500` instead of launching.

- [#77](https://github.com/devultur/devultur/pull/77) [`e0c8397`](https://github.com/devultur/devultur/commit/e0c8397c37d87175ff1f363c663c25f18581468e) Thanks [@demarchenac](https://github.com/demarchenac)! - Sign a job's `callbackUrl` requests with the job's webhook secret.

  When a transcode or captions job has a webhook (`config.webhooks` for its scope, or `MEDIA_WEBHOOK_SECRET`), each
  event sent to its `callbackUrl` carries the Standard Webhooks headers, signed with the secrets of that webhook as they
  are when the event is sent. The bearer doesn't change (`webhookCredential`, else `runnerCredential`): a plugin that sets
  `webhookCredential: ""` leaves the signature as the callback's only credential. Without a webhook, callbacks are sent
  as before.

- [#74](https://github.com/devultur/devultur/pull/74) [`ea0ee8b`](https://github.com/devultur/devultur/commit/ea0ee8bc0a42fa57a24ce1c97420a8c4d69cce2c) Thanks [@demarchenac](https://github.com/demarchenac)! - The transcode runner works on small disks. When the source doesn't fit twice in the free space of `/tmp`, ffmpeg reads it from the worker over HTTP (Range requests, the download token in a header, reconnects on network errors) instead of downloading it first. HLS segments are uploaded and deleted while the encode runs (`-hls_flags temp_file`, so a segment on disk is always complete) instead of all at the end, and the master playlist takes the bandwidth of those segments from the sizes recorded at upload. A runner with a 20 GB disk can now transcode sources larger than its disk. `TRANSCODE_STREAM_ABOVE_BYTES` (optional Worker var) streams every source above that size.

- [#64](https://github.com/devultur/devultur/pull/64) [`614f7db`](https://github.com/devultur/devultur/commit/614f7db82e3d797b9273ea7ba1c80123186df566) Thanks [@demarchenac](https://github.com/demarchenac)! - Send signed media lifecycle webhooks.

  - `media.deleted` from `DELETE /v1/media/videos/:id`, `DELETE /v1/media/:key` and a download grant's
    `DELETE /v1/grant/file` when something was deleted (none when a lock refuses it), and `media.changed` for lock and
    hold changes, overwritten originals (`replaced`) and originals deleted after a transcode or by key
    (`original-deleted`). A grant's delete says `reason: "grant"` and the grant's public id in `grantId` (never its
    secret); a delete with an API key says `reason: "api"`.
  - Configured with `config.webhooks` (`url`, `secret`, `events`), per scope through the request state, or the
    `MEDIA_WEBHOOK_URL` / `MEDIA_WEBHOOK_SECRET` variables. Signed with Standard Webhooks headers; several secrets
    during a rotation. Only `https` URLs on public hosts, unless `allowUnsafeUrl` is set for local development.
  - With a `WEBHOOK_QUEUE` binding and the `createWebhookConsumer({ plugins })` (or `deliverWebhooks`) consumer,
    failures are retried after 30 s, 2 min, 10 min, 1 h and then 6 h, up to 8 attempts, then sent to the dead-letter
    queue. Without one, a single attempt after the response, at most 10 per request. A request's events are handed off
    once, after the route. Each attempt is logged in `MEDIA_KV` at `webhook-delivery:{id}` for 7 days.
  - Queued events and transcode jobs store only the webhook's `scope`; each attempt resolves its URL and current secrets
    (from the variables, `staticConfig`, or a plugin's `resolveWebhookTarget`), so no secret is stored and a rotation
    applies to queued events. A `config.webhooks` set per request needs its own `scope` (`updateRequestState` throws
    without one); only `staticConfig` defaults it to `config`.
  - `onMediaEvent` plugin hook: when a plugin provides it, it gets the events and the built-in delivery is skipped.
  - `deletePrefixRespectingLocks` takes `onDeleted`; `mediaDeletedEvents` and `sendMediaEvents` turn its report into
    one `media.deleted` per media and send them.
  - Transcode and captions events can also go to the webhook, opted in through `events`.

- [#78](https://github.com/devultur/devultur/pull/78) [`b125aa6`](https://github.com/devultur/devultur/commit/b125aa69b956341738e6d6ce3e02cb1c4190cafe) Thanks [@demarchenac](https://github.com/demarchenac)! - Renditions and MP4s are encoded with the x264 `faster` preset instead of `fast`. On a 5-minute 1080p live-action source this took about 25% less CPU, and the output came out about 8% smaller at the same CRF with nearly the same quality (SSIM 0.9874 against 0.9880). Every runner gets the saving.

### Patch Changes

- [#75](https://github.com/devultur/devultur/pull/75) [`6685e43`](https://github.com/devultur/devultur/commit/6685e433daaae2259cb29d9dd0723cecfa377fe0) Thanks [@demarchenac](https://github.com/demarchenac)! - The `cloudflare` transcode runner no longer loses jobs longer than a minute or two. The runtime evicted the idle `TranscodeContainer` Durable Object, and the container with it, mid-encode and without any event, so the video stayed `transcoding`. An alarm now keeps the object awake, a minute at a time, until the container exits.

- Updated dependencies [[`0ac0b0c`](https://github.com/devultur/devultur/commit/0ac0b0c13bb07848392f5494fbb6b5af2f710960)]:
  - @devultur/core@1.7.0

## 1.6.1

### Patch Changes

- [#72](https://github.com/devultur/devultur/pull/72) [`882a171`](https://github.com/devultur/devultur/commit/882a171c7b4ae5cba0255d49cb0f2d39dc5da7db) Thanks [@demarchenac](https://github.com/demarchenac)! - A download link whose file was deleted answers `410 file_gone` instead of `404`: the link existed, its file doesn't (`@devultur/convex` labels the code in English and Spanish). Removes the reads of the field names renamed before 1.0 in download links and pending uploads (`callerContext`, `objectMetadata`), now that no link or pending upload written with them can still be alive, and two unused bindings in `useVideoPlayer`.

- Updated dependencies []:
  - @devultur/core@1.6.1

## 1.6.0

### Minor Changes

- [#68](https://github.com/devultur/devultur/pull/68) [`c8bc99d`](https://github.com/devultur/devultur/commit/c8bc99dbbd4e904ed6735ef26de668d7eb239501) Thanks [@demarchenac](https://github.com/demarchenac)! - Download grants: a capability over one private file that another system can use to issue short download links, without holding a credential of the Worker.

  - `files.createDownloadGrant(key, { expiresIn?, link?: { maxExpiresIn?, maxUses? }, maxLinks?, canDelete?, metadata? })` returns the grant (`dvg_…`, shown once) and its public id (`dgr_…`). It lives as long as its file (30 days at most without a TTL) and dies with it, including when the key is overwritten. `files.listDownloadGrants(key)` and `files.revokeDownloadGrant(id)` manage them.
  - `createGrantClient(grant, baseUrl)` is what the grant's holder uses: `head()` (with `encrypted`, the grant's `metadata` and its expiry), `createDownloadLink()` within the caps (`400 link_exceeds_grant`, `410 grant_exhausted`), `delete()` when the grant allows it (behind the lock guard) and `revoke()`. The grant travels only in `Authorization: Bearer`; in `?token=` it's refused (`401 grant_in_query`).
  - `DownloadLink` gains `id`, the link's opaque id.
  - `@devultur/self-host`: the `DownloadGrants` Durable Object (binding `DOWNLOAD_GRANTS`, a `v2` migration with `new_sqlite_classes = ["DownloadGrants"]`), routes `/v1/token/grant` (owner) and `/v1/grant/*` (bearer) in `downloadLinks()`, the `authorizeGrant` plugin hook, `download-grant` as a `CredentialKind`, and `issuedGrant`, `revokedGrant` and `grantDeletedKey` in the route result. Without the binding the grant routes answer `501`.
  - `@devultur/convex`: the new error codes, with English and Spanish labels.

### Patch Changes

- Updated dependencies [[`c8bc99d`](https://github.com/devultur/devultur/commit/c8bc99dbbd4e904ed6735ef26de668d7eb239501)]:
  - @devultur/core@1.6.0

## 1.5.2

### Patch Changes

- [#60](https://github.com/devultur/devultur/pull/60) [`f12aef1`](https://github.com/devultur/devultur/commit/f12aef1e5f998560f0c9f54f21b44e9d728add51) Thanks [@demarchenac](https://github.com/demarchenac)! - A smaller shared chunk behind `@devultur/convex/react/hooks`, and `useCanDeliver()`.

  - The contexts and the hooks that only read them (`useDevultur`, `useDevulturOptional`, `useDevulturApi`, `useDevulturProgress`, `useCanDeliver`) now sit in a chunk of their own, apart from `useMediaUrl`, `useVideoProps` and `@devultur/core`'s URL helpers. An app that imports `useDevulturOptional` from `@devultur/convex/react/hooks` and lazy-loads `@devultur/convex/react` now loads 0.4 kB gzipped of devultur code up front instead of 3.2 kB (minified, with Rolldown). The contexts are still the same objects in both entries.
  - `useCanDeliver()`, from `@devultur/convex/react/hooks` and `@devultur/convex/react`, is `true` only under a provider with a non-empty `baseUrl`, where `useMediaUrl`, `useVideoProps` and `url()` can build URLs. `useDevulturOptional()` is non-null under a `<DevulturProvider>` without `baseUrl` too. A private media also needs the viewer token, which `tokenStatus` reports.

- Updated dependencies [[`f12aef1`](https://github.com/devultur/devultur/commit/f12aef1e5f998560f0c9f54f21b44e9d728add51)]:
  - @devultur/core@1.5.2

## 1.5.1

### Patch Changes

- [#58](https://github.com/devultur/devultur/pull/58) [`34a247d`](https://github.com/devultur/devultur/commit/34a247da4d7c6c33fa82ca13ac16946c70f169d2) Thanks [@demarchenac](https://github.com/demarchenac)! - Shipped guides, a lightweight hooks entry, typed function results and Node-resolvable component imports.

  - Each package ships the guides its README links to, in `docs/guides/` (`@devultur/react` and `@devultur/convex` ship `video-player.md`). The READMEs name the shipped path next to the GitHub link.
  - `@devultur/convex/react/hooks` exports `DevulturContext`, `DevulturApiContext`, `DevulturProgressContext`, `useDevultur`, `useDevulturOptional`, `useDevulturApi`, `useDevulturProgress`, `useMediaUrl` and `useVideoProps` without the components or Convex's client: an app importing only `useDevulturOptional` from it bundles under 1 kB gzipped. They are the same objects `@devultur/convex/react` exports (which now exports the contexts too), so a provider from one fills the hooks of the other.
  - The functions `defineDevulturFunctions` and `Devultur.exposeApi` register return the component's results instead of `any`: `getMedia` is a `MediaDocument | null` (a `MediaRecord` with `_id` and `_creationTime`), `listMediaPage` and `searchMedia` a `PaginationResult<MediaDocument>`, and so on (`DevulturFunctionResults`). The `Devultur` methods that returned `any` are typed the same way. Arguments are unchanged. Nothing changes at runtime, but code that relied on `any` (an unguarded `null`, a field the record doesn't have, or an app type the results don't match) now fails to compile.
  - The compiled component (`dist/component`) imports its own modules with a `.js` extension, so convex-test runs it from `node_modules` without `server.deps.inline`.

- Updated dependencies [[`34a247d`](https://github.com/devultur/devultur/commit/34a247da4d7c6c33fa82ca13ac16946c70f169d2)]:
  - @devultur/core@1.5.1

## 1.5.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.5.0

## 1.4.3

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.4.3

## 1.4.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.4.2

## 1.4.1

### Patch Changes

- Updated dependencies [[`0fb3251`](https://github.com/devultur/devultur/commit/0fb3251b16689ee3558b793b7d4bb2dfb64bc051)]:
  - @devultur/core@1.4.1

## 1.4.0

### Minor Changes

- [#45](https://github.com/devultur/devultur/pull/45) [`d4caa15`](https://github.com/devultur/devultur/commit/d4caa159ef2f45defc75a3f3e93f7ef4e18c225f) Thanks [@demarchenac](https://github.com/demarchenac)! - Record and edit media metadata.

  - The Worker reads an image's width and height from its header bytes on a single PUT (PNG, JPEG, GIF, WebP, AVIF),
    keeps them in the object's metadata and returns them on GET/HEAD (`x-devultur-image-width` / `-height`,
    `IMAGE_WIDTH_HEADER` / `IMAGE_HEIGHT_HEADER`). `files.head()` returns them as `width` / `height`.
  - The component's `media` records gain optional `title`, `alt`, `tags`, `pageCount` and `searchText` (title and
    filename, lowercased, behind a `search_text` search index). Records from before stay valid; no migration.
  - `confirmUpload` records the Worker's image size over the client's, and takes an optional `pageCount` (PDFs). The
    client's `width`, `height` and `pageCount` are hints: whole numbers from 1 to 100,000; another value is dropped
    (and logged) and the upload is recorded without it.
    `upload(file, { pageCount })` passes it, and `countPdfPages(file)` from `@devultur/convex/pdfjs` counts it with pdf.js.
  - `updateMediaMeta({ key, title?, alt?, tags? })`, in `defineDevulturFunctions` (guarded) and `Devultur.exposeApi`, and
    `devultur.updateMediaMeta(ctx, args)` from your server. Trimmed, tags deduplicated; title up to 200 characters, alt up
    to 1,000, up to 20 tags of 50. `invalid_media_metadata` has English and Spanish labels.
  - `DevulturMedia`, `dv.media()` and `mediaFromRecord` gain optional `title`, `alt`, `tags`, `sizeBytes`, `duration` and
    `pageCount`. `<Image>` uses `media.alt` when no `alt` is passed.

### Patch Changes

- Updated dependencies [[`d4caa15`](https://github.com/devultur/devultur/commit/d4caa159ef2f45defc75a3f3e93f7ef4e18c225f)]:
  - @devultur/core@1.4.0

## 1.3.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.2

## 1.3.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.1

## 1.3.0

### Minor Changes

- [#35](https://github.com/devultur/devultur/pull/35) [`beea095`](https://github.com/devultur/devultur/commit/beea095) Thanks [@demarchenac](https://github.com/demarchenac)! - Uploads are checked against their declared Content-Type. The Worker reads the first 4 KB of the plaintext and compares
  them with a signature table (PDF, PNG, JPEG, GIF, WebP, AVIF, HEIF, MP4/MOV/M4A, WebM/Matroska, MP3, Ogg, WAV, FLAC,
  zip-based documents, plain text, CSV and JSON). Types outside the table keep their declared type, and a transcode's
  outputs, written with the runner's own types, are never checked.

  **The default (`contentSniffing: "scriptable"`) only rejects markup:** a "PDF", image or text upload that is really
  HTML, SVG or XML answers `415 content_type_mismatch` (with `declared` and `detected`) and stores nothing. Any other
  mismatch is stored with its declared type, as before. Every mismatch is logged as
  `[content-sniff] {declared, detected, key, action}`. You can opt into `"reject"` (415 for every mismatch),
  `"octet-stream"` (a mismatching single PUT is stored as `application/octet-stream`) or `"off"` with
  `defaultPlugins({ contentSniffing })`. The security guide lists the real files the stricter modes turn away.

  For a multipart upload, every upload of part 1 is checked: a rejected one aborts the upload and deletes its pending
  upload and encryption key. `complete` answers `409 content_unverified` unless it names the part 1 that was checked.
  `uploadMultipart` (`@devultur/core`) makes up to 3 attempts at a complete that gets `content_unverified`, with a
  growing delay.

  Delivery also adds `Cross-Origin-Resource-Policy: cross-origin` to public media, and the sandbox policy for risky types
  is now `Content-Security-Policy: sandbox; default-src 'none'`.

- [#32](https://github.com/devultur/devultur/pull/32) [`dd5ba94`](https://github.com/devultur/devultur/commit/dd5ba94825a5aca1134f7ffd1bf3ca2fa89a7eaa) Thanks [@demarchenac](https://github.com/demarchenac)! - **Behaviour change:** media delivery (`GET /v1/media/*`) and download-link responses now carry
  `X-Content-Type-Options: nosniff`. A file whose type is outside the safe-inline list (images except SVG, `video/*`,
  `audio/*`, PDF, plain text, CSV, JSON, VTT, HLS playlists) is also served with `Content-Security-Policy: sandbox` and
  `Content-Disposition: attachment`, so opening an uploaded HTML, SVG, XML or JavaScript file downloads it instead of
  running its scripts on the media origin. Edge copies store the headers, and copies cached before this release get
  them on the way out. Playback, captions, images, PDFs and range requests are unchanged.

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.0

## 1.2.0

### Minor Changes

- [#27](https://github.com/devultur/devultur/pull/27) [`6eb3aa4`](https://github.com/devultur/devultur/commit/6eb3aa461d0c18cfc5f71fb0fd23663df23082df) Thanks [@demarchenac](https://github.com/demarchenac)! - Code that runs in your Worker (a plugin route, a scheduled sweeper) can now delete whole prefixes from the R2 binding without destroying retained files.

  - `deletePrefixRespectingLocks({ mediaBucket, keysBucket?, prefix, root?, cursor?, batchSize?, maxSubrequests? })` deletes what's free under a storage prefix the way `DELETE /v1/media/:key` does (with its encryption keys and its variants'; an emptied video folder also loses its HLS key and transcode-completed marker, sparing keys of uploads in flight) and keeps what's locked, with its keys, variants and lock records. It returns `{ deletedCount, deletedBytes, deletedKeyCount, retainedCount, retainedBytes, retained, skippedCount, cursor?, subrequests }`. It never makes more than `maxSubrequests` bucket calls (default 40, under the Workers Free plan's 50 subrequests per request; raise it on a paid plan), never stops halfway through an object, and returns a `cursor` to resume from.
  - It takes no `now`: locks are judged by the real clock, so no option can make a retention read as expired. A cursor works only with the prefix it was returned for; a malformed or out-of-bounds one throws `RangeError` before any bucket call.
  - Lock records and audit objects are never touched, and a key not laid out like the Worker's (no `public`/`private` segment where expected) is kept and reported with `unrecognized: true`.
  - `readObjectLock({ mediaBucket, root?, now? }, storageKey)` returns the lock in force on one stored object (`{ locked, hold, until?, mode?, unreadable?, unrecognized?, lockedBy? }`), resolved like the routes do: the upload lock or the version-bound lock record, unreadable records held, a video's files inheriting from its raws and an image's variants from it (both free under `original-only`).
  - `retainedSummary({ mediaBucket, prefix, cursor?, now? })` answers "can this be deleted?" without deleting: `{ scannedCount, retainedCount, retainedBytes, latestUntil?, hasHold, cursor?, subrequests }`, bounded the same way.

  Keys are full storage keys; the storage prefix each lives under is read from the key, or passed as `root`. See "Deleting a prefix from your own code" in the object lock guide.

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.2.0

## 1.1.0

### Minor Changes

- [#18](https://github.com/devultur/devultur/pull/18) [`498165c`](https://github.com/devultur/devultur/commit/498165c9addd86e27d9c77dfb51fb1895bc1c15c) Thanks [@demarchenac](https://github.com/demarchenac)! - Change locks after upload, and audit every lock event.

  - `GET /v1/lock/:key` reads an object's lock. `PUT /v1/lock/:key` sets or extends it (`mode`, `until`, `period`, `derivatives`). These are bearer-only control routes.
  - Compliance only extends. A governance retention can be shortened or removed (`remove: true`) only with `bypassGovernance` and the approval of an `authorizeLockChange` plugin hook. Otherwise the answer is `403 lock_privilege_required`.
  - Changes go to a compare-and-swap sidecar under `__lock/` (a concurrent change gets `409 lock_conflict`). The sidecar is bound to the object version it was written for.
  - Every change, rejected delete or overwrite, and retained original is audited: a structured log line, a create-only record under `__lock-audit/{yyyy-mm-dd}/`, and the `onLockAudit` hook.
  - Owner reads carry `x-devultur-lock-until` and `x-devultur-lock-hold`.
  - A completed transcode is now recorded durably. A locked video can be re-transcoded until a transcode completes, and not after.

- [#16](https://github.com/devultur/devultur/pull/16) [`1722bb7`](https://github.com/devultur/devultur/commit/1722bb760745578d6676e8abe72ca98b1c898dae) Thanks [@demarchenac](https://github.com/demarchenac)! - Lock files at upload and refuse to delete them while locked. An upload takes `lock` (`retention` and `hold`) or `hold` from the request, from the upload token (`lock` on `POST /v1/token/upload`, a minimum the request can't loosen) or from `config.lock`, and stores it on the object in the same write. `DELETE /v1/media/:key` and `DELETE /v1/media/videos/:videoId` answer `409 retention_active` with `{ key, mode, until, hold }` while the file, or for a video's derived files its original (`retention.derivatives: "inherit"`), is locked; deleting the encryption keys is refused the same way. A locked original is kept after a transcode even with `deleteOriginalOnSuccess`. Keys under `__lock/` and `__lock-audit/` are reserved.

- [#19](https://github.com/devultur/devultur/pull/19) [`d558f92`](https://github.com/devultur/devultur/commit/d558f9263273891b292e0c02835b18151089413d) Thanks [@demarchenac](https://github.com/demarchenac)! - Set and release holds. `POST /v1/lock/hold` takes `{ hold, keys }` (up to 50 keys) or `{ hold, prefix, cursor? }` (50 objects per page) and answers `{ updated, skipped, cursor? }`. It is the one way to change a hold, including for a single object. A hold never touches the retention. Releasing it starts a `period` at release time; without a retention, the object is free again. Each page goes through `authorizeLockChange` (`hold` or `release`), and every object changed is audited. An upload that carries a lock now gets its first audit record (`set`, with the uploader as actor).

- [#17](https://github.com/devultur/devultur/pull/17) [`125a5bf`](https://github.com/devultur/devultur/commit/125a5bf08c0d201f6f3e0799fe6b101756c9ee39) Thanks [@demarchenac](https://github.com/demarchenac)! - Refuse to overwrite locked files. The upload PUT, multipart create and complete, captions and re-transcodes answer `409 retention_active` when they would replace a locked file or a retained output of a locked video. New outputs and new caption locales are still allowed, and so is the first transcode of a locked video. `POST /v1/upload` with `overwrite: true` refuses a locked asset before any bytes are sent. Every upload write is conditional on the object the check saw. If it changed in between, the upload answers `409 write_conflict` and removes the encryption key it created, and the client retries.

  While a transcode job is in progress (status `queued` or `running`), the runner's credential can still rewrite that job's own outputs, so an upload retry doesn't fail on a locked video. From `transcode.complete` on, those outputs are protected like any other derived file.

  A first transcode of a locked video that failed can be retried, and the new job may overwrite the partial outputs. Only a transcode that completed blocks re-transcoding.

### Patch Changes

- [#23](https://github.com/devultur/devultur/pull/23) [`f12c61b`](https://github.com/devultur/devultur/commit/f12c61bdcd5ead664a88641843c18056421c8293) Thanks [@demarchenac](https://github.com/demarchenac)! - Encryption at rest fails closed. With `security.encrypt` on (Worker-wide or per resource) and no `KEYS_BUCKET` bound, the Worker used to store private files in plaintext without a word. It now refuses with `503 keys_bucket_missing` and stores nothing:

  - `POST /v1/upload` refuses before the client uploads any bytes, and the upload `PUT` and multipart create refuse as a backstop.
  - `POST /v1/transcode` refuses to launch a private video, whose HLS segments couldn't be encrypted.
  - `POST /v1/captions` refuses before transcribing a private video.

  **Behaviour change for misconfigured Workers:** a Worker with `encrypt` on and no `KEYS_BUCKET` now answers `503` to those requests instead of storing plaintext. Bind a `KEYS_BUCKET` (see the self-host guide) or turn `encrypt` off. Public files, HLS segments and Workers with encryption off are unaffected. The code is exported as `KEYS_BUCKET_MISSING_CODE`.

  **Upgrading:** nothing already stored is encrypted after the fact. Private files that a Worker with `encrypt` on and no `KEYS_BUCKET` stored in plaintext stay plaintext, and so do their image variants. Re-upload them, with `KEYS_BUCKET` bound, to encrypt them.

- [#26](https://github.com/devultur/devultur/pull/26) [`a83507e`](https://github.com/devultur/devultur/commit/a83507e580fc30ccb81fc49ffa9b660fb8bbc312) Thanks [@demarchenac](https://github.com/demarchenac)! - A delete no longer destroys the encryption key of an upload still writing the same key.

  - `DELETE /v1/media/:key` sweeps only the deleted version's key and the keys written before it. A key written after it belongs to an upload in flight (a multipart overwrite created before the delete, or a PUT between its key and its write), which now completes into an object that decrypts.
  - The upload PUT and the multipart complete check that their key still exists right before writing the object. If it's gone, they answer `500 encryption_key_missing` (exported as `ENCRYPTION_KEY_MISSING_CODE`) and store nothing; the multipart session is aborted, so the client uploads again.
  - A retried or concurrent multipart complete no longer deletes the key of the object the first complete wrote.

- [#25](https://github.com/devultur/devultur/pull/25) [`def83a3`](https://github.com/devultur/devultur/commit/def83a364ad03b1397805d6488af33bbf7a93252) Thanks [@demarchenac](https://github.com/demarchenac)! - Object lock fixes from a second security review:

  - **Edge cache:** an owner read (Worker secret) never reads or stores a public edge copy, and gets the private form of the file's `Cache-Control`, so an expired file and the `x-devultur-lock-*` headers never reach a shared cache. A copy's TTL is capped at the file's `expiresAt`, and a copy found past it is ignored (`410`).
  - **Lock records outlive deletes:** deleting or overwriting a file leaves its lock record in place, inert (it's bound to the replaced version). A hold or retention set on the new file right after the write is no longer lost.
  - **Bounded listings:** `GET /v1/assets` reads at most 32 lock records (`MAX_EXPIRED_LOOKUPS`) per page for expired entries. Past that, the page ends early with a cursor that resumes after its last entry.
  - **Derived files expire:** transcode outputs (HLS, MP4, thumbnails, poster, storyboard) inherit the earliest `expiresAt` of the video's raws, and captions the one of their source, so they answer `410` with it.
  - **Encryption keys of replaced versions:** an overwrite deletes the replaced version's key, and a delete sweeps the keys the object's versions left behind (never an asset nested under its path, nor an upload in flight).
  - **Unreadable lock records:** a lock record (or upload `lock` metadata) that can't be read stays held. A release is skipped with `lock_record_unreadable` (new `HoldSkip` reason in `@devultur/core`), and `PUT /v1/lock/<key>` answers `409 lock_record_unreadable`.
  - **Docs:** the expiry cleanup is the operator's to run (none ships), listings expose retention to whoever can list, and how to repair an unreadable lock record.

  **Upgrading:**

  - Purge the edge cache after deploying. Edge copies stored before 1.1.0 lack the expiry cap and can be served for up to 7 days.
  - Transcode outputs written before 1.1.0 carry no `expiresAt`, so they stay readable after their video's raw expires. Re-transcode or delete those videos to bring them in line.

- [#22](https://github.com/devultur/devultur/pull/22) [`54796f4`](https://github.com/devultur/devultur/commit/54796f4bf7f18ee7d510928552c7357649523f32) Thanks [@demarchenac](https://github.com/demarchenac)! - Object lock fixes from a security review:
  - **Nested assets:** deleting an asset no longer deletes the encryption keys of assets nested under its path.
  - **Stale lock records:** a lock record is bound to R2's per-write `version`, never the etag (the content's MD5, which repeats). A stale record can't free a re-uploaded file with identical bytes.
  - **Held periods:** while a hold is set, a retention `period` can't be swapped for an `until`. Compliance refuses it, and governance needs the privilege.
  - **Period bound:** a `period` is capped at 100 years, and an expiry that can't be computed is refused rather than failing with a 500.
  - **Bulk holds:** a hold by prefix skips the Worker's own `__lock/` and `__lock-audit/` records.
  - **Hook refusals:** a hold refused by `authorizeLockChange` is audited.
  - **Completion marker:** the durable transcode completion marker is written from the job's signed ticket, so it no longer depends on the 24 h launch record.
  - **Invalid release times:** a lock record with an invalid hold release time fails closed.
  - **Authenticated PUTs:** an authenticated `PUT /v1/upload/<key>` with no pending upload gets `config.lock` (originals only).
  - **Retention vs expiry:** these are now separate, as in S3 Object Lock. Retention preserves a file; it doesn't extend access to it.
    - Past `expiresAt`, viewers, public requests and download links get `410`, even for a retained file.
    - The owner (Worker secret) can still read a retained file, which isn't deleted until its lock ends.
    - `GET /v1/assets` lists expired-but-retained files with `expired: true` and `retainedUntil` or `hold: true` (new optional `AssetEntry` fields in `@devultur/core`).
    - A lock may now outlive `expiresAt`: the `400 lock_conflicts_expiry` refusal is gone.
  - **Conditional writes:** writes over an existing object are also pinned by its upload time, not only its etag.
- Updated dependencies [[`7c3f197`](https://github.com/devultur/devultur/commit/7c3f197f67b8f8254b2376c7f7f8b6fac3659dc8), [`4bb7223`](https://github.com/devultur/devultur/commit/4bb722383ee58ecd123db448fc487638c46f3e21), [`240b366`](https://github.com/devultur/devultur/commit/240b366d7b5134bca0927d7b7a4d885ad088d879), [`def83a3`](https://github.com/devultur/devultur/commit/def83a364ad03b1397805d6488af33bbf7a93252), [`54796f4`](https://github.com/devultur/devultur/commit/54796f4bf7f18ee7d510928552c7357649523f32)]:
  - @devultur/core@1.1.0

## 1.0.3

### Patch Changes

- Updated dependencies [[`1f6cc5a`](https://github.com/devultur/devultur/commit/1f6cc5a6982aed728b1e8c1b1d8299e7bf7e6252)]:
  - @devultur/core@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.0.2

## 1.0.1

### Patch Changes

- [#1](https://github.com/devultur/devultur/pull/1) [`7c049c2`](https://github.com/devultur/devultur/commit/7c049c2b7613c2f7b01b92692e43c1150e025d11) Thanks [@demarchenac](https://github.com/demarchenac)! - Add a package description and keywords so the packages show up in npm search with a summary

- Updated dependencies [[`7c049c2`](https://github.com/devultur/devultur/commit/7c049c2b7613c2f7b01b92692e43c1150e025d11)]:
  - @devultur/core@1.0.1
