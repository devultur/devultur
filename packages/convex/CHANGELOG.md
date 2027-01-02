# @devultur/convex

## 1.18.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.1
  - @devultur/react@1.18.1

## 1.18.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.0
  - @devultur/react@1.18.0

## 1.17.3

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.3
  - @devultur/react@1.17.3

## 1.17.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.2
  - @devultur/react@1.17.2

## 1.17.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.1
  - @devultur/react@1.17.1

## 1.17.0

### Patch Changes

- Updated dependencies [[`0f71a56`](https://github.com/devultur/devultur/commit/0f71a56c39031eb7954fa1274b8df420c5bba630)]:
  - @devultur/core@1.17.0
  - @devultur/react@1.17.0

## 1.16.0

### Minor Changes

- [#151](https://github.com/devultur/devultur/pull/151) [`cc858bc`](https://github.com/devultur/devultur/commit/cc858bc2bed2c60c318fab13d8882ec6577cfce2) Thanks [@demarchenac](https://github.com/demarchenac)! - Open a PDF at a page and highlight a passage. `<Preview>` takes `initialPage`, which scrolls to that page once the document opens, and `highlights`, areas of its pages in fractions of their size. The new `<PdfUrlPreview src>` shows a PDF by its address, such as one of your app's static files, and needs no `DevulturProvider`.

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.16.0
  - @devultur/react@1.16.0

## 1.15.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.15.1
  - @devultur/react@1.15.1

## 1.15.0

### Minor Changes

- [#146](https://github.com/devultur/devultur/pull/146) [`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59) Thanks [@demarchenac](https://github.com/demarchenac)! - Viewer tokens for one media. `issueToken(userId, { key })` and `POST /v1/token` with a `key` give a token that opens only that media: a video with its playlist, segments, HLS key, poster, storyboard and captions, an image with its transforms, or one `asset/` file. A public media needs no token, so its key gets `400 invalid_key`. In Convex, the exposed `issueViewerToken` takes `key` too, so your guard decides on that file and `tokenArgs={{ key }}` works; the component's own also takes `expiresIn`, for your server only.

  Update the Worker first: one from before this version ignores `key`, and `issueToken` then throws `token_key_unsupported` instead of returning a token that opens everything.

  Plugins: `issueCredential` gets the media in `path` for a viewer token too. A `res` claim still limits the token, whatever `key` the request asks for, and it can name one exact path by ending in `$`. A plugin that reads `res` itself uses the new `resourceCovers`, the rule the delivery gate follows.

### Patch Changes

- [#146](https://github.com/devultur/devultur/pull/146) [`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59) Thanks [@demarchenac](https://github.com/demarchenac)! - The providers issue a new viewer token whenever `tokenArgs` change, also on the way back to earlier ones. Before, going back after a failed issuance could show the first token again and never renew it. Another `issueViewerToken` action also drops the token of the previous one.

  A press on `<DownloadLink>` (and `<DocumentLink>` or `<AttachmentCard>`) before the viewer token is there waits for it, instead of failing with a 401. When the token can't be issued, `<DownloadLink onDownloadError>` gets `token_unavailable`, and the next press asks for the token again. Before, it needed `retryToken()`.

  A viewer token refused because it expired is replaced once, like one of another session. That happens after a failed renewal, or when the computer slept through it. Before, private media failed with a 401 until `retryToken()` or a reload.

  `<DownloadLink onDownloadError>` also gets `http_error`, without a `status`, when the connection is lost. Before, nothing was reported. `getCaptionsText` no longer changes when its token is replaced, so an effect that depends on it doesn't fetch the captions again. Without a token it rejects with `token_unavailable`, and once an issuance failed it no longer asks for one: `retryToken()` does.

- Updated dependencies [[`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59)]:
  - @devultur/core@1.15.0
  - @devultur/react@1.15.0

## 1.14.1

### Patch Changes

- Updated dependencies [[`b1600a4`](https://github.com/devultur/devultur/commit/b1600a4ba6e6d2c4a336fa98129cfc0f54093ca2)]:
  - @devultur/core@1.14.1
  - @devultur/react@1.14.1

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
  - @devultur/react@1.14.0

## 1.13.0

### Minor Changes

- [#136](https://github.com/devultur/devultur/pull/136) [`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0) Thanks [@demarchenac](https://github.com/demarchenac)! - Know what happened to a download link. `createDownloadLink` takes `metadata` (who the link is for), and a webhook that lists them gets `download.started`, `download.finished` (with `isComplete` and `bytesSent`) and `download.rejected`. In Convex, `registerDevulturWebhook` runs your `onDownload` mutation once per event; the component's own route acknowledges them.

  TypeScript: `WebhookEvent` has three more types. Code that finds the last type by elimination (`if (event.type === "media.deleted") … else …`) has to name it.

  Update `@devultur/convex` before you list these events for a webhook that points at the component's route: earlier versions answer `400` to them. In general, update it before the Worker: `onDownload` refuses a `reason` it doesn't know.

- [#137](https://github.com/devultur/devultur/pull/137) [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51) Thanks [@demarchenac](https://github.com/demarchenac)! - Make sure that a file is encrypted at rest. `requireEncryption` on `uploadAsset`, `uploadLargeFile`, `uploadFile`, `createUploadUrl` and `uploads.createToken` refuses the upload with `412 encryption_required`, before any byte is sent, when the file wouldn't be encrypted. `files.head(key)` now says whether the stored file is `encrypted`. Code that builds a `FileHead` itself, such as a typed mock, needs the new field.

- [#135](https://github.com/devultur/devultur/pull/135) [`b275f5f`](https://github.com/devultur/devultur/commit/b275f5f553df80a9fb7304ff0d526a7406eb1fe1) Thanks [@demarchenac](https://github.com/demarchenac)! - `<Preview>` and `<PdfThumbnail>` draw scanned PDFs that used to show as blank pages. `loadPdfjs` now finds pdf.js's image decoders (JBIG2, CCITT and JPEG 2000), and `PdfPreviewProvider` takes a `wasmUrl` for when your bundler can't resolve them, as in `vite dev`. When a page needs a decoder that can't be loaded, the whole document renders its `fallback` with `render_failed` instead of a blank page.

  If you pass a pdf.js loader of your own instead of `loadPdfjs`, set `wasmUrl` when you upgrade. Without it, a document with one of these images, even a small logo on a page of text, now shows its `fallback`.

### Patch Changes

- Updated dependencies [[`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0), [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51)]:
  - @devultur/core@1.13.0
  - @devultur/react@1.13.0

## 1.12.1

### Patch Changes

- [#128](https://github.com/devultur/devultur/pull/128) [`a4c320e`](https://github.com/devultur/devultur/commit/a4c320ed274f10c1c48562aeaab17cecbe167aa3) Thanks [@demarchenac](https://github.com/demarchenac)! - A video that is being served, or that an earlier launch is still transcoding, keeps its state when the Worker refuses to transcode it again: `processVideo` throws the Worker's error, and the record is no longer marked as failed. A video that was never transcoded is still marked as failed.

- Updated dependencies []:
  - @devultur/core@1.12.1
  - @devultur/react@1.12.1

## 1.12.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.12.0
  - @devultur/react@1.12.0

## 1.11.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.11.2
  - @devultur/react@1.11.2

## 1.11.1

### Patch Changes

- Updated dependencies [[`0818749`](https://github.com/devultur/devultur/commit/08187497d641e8e9e390ceddda3e2f623fa7912f)]:
  - @devultur/core@1.11.1
  - @devultur/react@1.11.1

## 1.11.0

### Patch Changes

- [#116](https://github.com/devultur/devultur/pull/116) [`f4fbc90`](https://github.com/devultur/devultur/commit/f4fbc90496ab88705e9ff519087040a41e247a4d) Thanks [@demarchenac](https://github.com/demarchenac)! - Refuse a transcode report (`POST /v1/webhooks/transcode`) that doesn't carry the signed ticket of its own job:
  `401 job_ticket_invalid`. Before, `TRANSCODE_WEBHOOK_SECRET` alone was enough to end the job of any video, which also
  deletes its original when the Worker doesn't keep originals. The transcode script has always sent the ticket, so jobs
  already running finish normally. Only a runner that reports by itself, without the script, has to send its `JOB_TICKET`
  variable in the `X-Devultur-Job` header. Changing `DELIVERY_SIGN_SECRET` invalidates the tickets of the jobs running then.

  `@devultur/convex` lists the new code, `job_ticket_invalid`: an app that writes its own labels for every error code has to
  add one for it.

  Plugins now get the job of every report in `getRouteResult(context).transcodeJob`. Before, only a completion had it, so a
  plugin couldn't tell whose transcode had failed.

- Updated dependencies [[`f8df43d`](https://github.com/devultur/devultur/commit/f8df43db0ee648e595063069fb93819103d33653)]:
  - @devultur/react@1.11.0
  - @devultur/core@1.11.0

## 1.10.1

### Patch Changes

- [#110](https://github.com/devultur/devultur/pull/110) [`dd4c3ec`](https://github.com/devultur/devultur/commit/dd4c3eccb4656b0f02291c219de4b95b0d25a6d7) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcode or captions event that arrives after a newer one of its kind is ignored: a retried `transcode.failed` no longer undoes a later `transcode.complete`. It compares events sent through the Worker's webhook, so the webhook has to take both types; a job's bare `callbackUrl` event doesn't say when it happened and is applied as it comes. A completed transcode also clears the error of an earlier failure.

- Updated dependencies []:
  - @devultur/core@1.10.1
  - @devultur/react@1.10.1

## 1.10.0

### Patch Changes

- Updated dependencies [[`f839cd2`](https://github.com/devultur/devultur/commit/f839cd2522d691e87b1c3b25513e31b7a594b2ae)]:
  - @devultur/core@1.10.0
  - @devultur/react@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [[`e643662`](https://github.com/devultur/devultur/commit/e643662b35b0fe5064f18dd60a8967f348b03b23)]:
  - @devultur/core@1.9.0
  - @devultur/react@1.9.0

## 1.8.1

### Patch Changes

- Updated dependencies [[`aac0438`](https://github.com/devultur/devultur/commit/aac0438c84f90f20bbb579af5824d13e2548cec2)]:
  - @devultur/core@1.8.1
  - @devultur/react@1.8.1

## 1.8.0

### Minor Changes

- [#99](https://github.com/devultur/devultur/pull/99) [`fd63fcc`](https://github.com/devultur/devultur/commit/fd63fcc27379dad55697bf0aed7d652b35a7ae0b) Thanks [@demarchenac](https://github.com/demarchenac)! - **Breaking React API changes.** `ImageCropper` at the package root and in `@devultur/react/image-cropper` now
  share one implementation. Import `@devultur/react/styles.css` once. Replace `file` with `src` and
  `minSourceWidth` with `minWidth`. The default layout has a resizable box and a confirm button. For the previous
  fixed frame, set `mode="frame" maxZoom={3}`.

  Custom children replace the layout. Replace `ImageCropperRenderProps` with the zoom and confirm parts. Each
  confirm inherits encoding options and callbacks from the root and can override them individually. The root's
  `className` includes the controls. Use `--dvltr-crop-max-height` to limit the viewport.

  In `CropUpload`, rename `minSourceWidth` to `minWidth` and `cropperClassName` to `className`. It now accepts
  `quality` and `onError`. Both Spanish locale entries export `imageCropperLabels` and `cropUploadLabels`.

- [#96](https://github.com/devultur/devultur/pull/96) [`888d150`](https://github.com/devultur/devultur/commit/888d150af8bb7593782bfdf2e94e013247757dc4) Thanks [@demarchenac](https://github.com/demarchenac)! - `VideoPlayer` from `@devultur/react` is now the player built from parts: the same component as
  `@devultur/react/video-player`'s root. Without children it lays the parts out itself; children take the place of that
  layout. New `VideoPlayerBigPlay` covers the video until the source first plays (the player's state has `started`, the
  root `data-started`), and `VideoPlayerPlay`, `VideoPlayerMute` and `VideoPlayerFullscreen` show icons unless `children`
  replace them.

  **Import the stylesheet.** The player no longer injects its CSS at runtime. Import its look once, at the top of your
  global stylesheet: `@import "@devultur/react/styles.css";`, or `@import "@devultur/convex/styles.css";` in an app that
  depends on `@devultur/convex` alone (its `<Preview>` plays videos in this player). With Tailwind CSS v4, name the
  layers' order first: `@layer theme, base, ui-sdk, devultur, components, utilities;`, and import ui-sdk's own `web.css`,
  if you use it, without `layer(components)`, or it overrides the player's look. The look sets its variables on `:root`;
  `--dvltr-thumb-width`, `--dvltr-thumb-height` and `--dvltr-thumb-shadow` are gone (`--dvltr-thumb-size` sizes the
  thumbs).

  Removed, and what replaces them (the parts come from `@devultur/react/video-player`):

  | Removed                                                            | Use                                                                                                                                                                                                                                                     |
  | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `aspectRatio`                                                      | `style={{ aspectRatio: "16 / 9" }}` or CSS on the root                                                                                                                                                                                                  |
  | `children` as a function of `VideoPlayerRenderProps`               | the parts, or `children` as a function of `VideoPlayerState`                                                                                                                                                                                            |
  | `ref: VideoPlayerRef`                                              | `controller={createVideoPlayerController()}`, with `toggleMute` as `toggleMuted` and `state` as `getState()`; `setPlaybackRate`, `setQuality` and `setCaption` throw for a speed, quality or locale the player doesn't offer; `ref` is the root `<div>` |
  | `useVideoPlayer`                                                   | the parts and a controller                                                                                                                                                                                                                              |
  | `useStoryboard`                                                    | `loadStoryboard`                                                                                                                                                                                                                                        |
  | `DefaultControls`                                                  | `VideoPlayer` without children, or `VideoPlayerControls` around the parts you pick                                                                                                                                                                      |
  | `PlayButton`, `FullscreenButton`, `TimeDisplay`                    | `VideoPlayerPlay`, `VideoPlayerFullscreen`, `VideoPlayerTime`                                                                                                                                                                                           |
  | `SeekBar`, `StoryboardPreview`                                     | `VideoPlayerSeek`, `VideoPlayerSeekPreview`                                                                                                                                                                                                             |
  | `VolumeControl`                                                    | `VideoPlayerMute` and `VideoPlayerVolume`                                                                                                                                                                                                               |
  | `QualityButton`, `SpeedButton`, `CaptionButton`, `CaptionSelector` | `VideoPlayerQualityMenu`, `VideoPlayerSpeedMenu`, `VideoPlayerCaptionsMenu`                                                                                                                                                                             |
  | `CaptionOverlay`                                                   | `VideoPlayerCaption`                                                                                                                                                                                                                                    |
  | `VideoPlayerRenderProps`, `CaptionSelectorProps`                   | `VideoPlayerState`                                                                                                                                                                                                                                      |

  `setVolume` now throws for values outside 0–1 and leaves both volume and mute unchanged.
  If your UI uses percentages, call `controller.setVolume(percent / 100)`.

  The render state's fields kept their meaning under the player's names: `isPlaying` is `playing`, `isMuted` `muted`,
  `isFullscreen` `fullscreen`, `activeCaption` `caption`, `qualityLevels` `qualities`, and `currentQuality` is
  `quality`, now the viewer's choice (`-1` for Auto) rather than the level streaming. `MediaUploadState`'s
  `playerProps` is typed from the player's options.

  What viewers notice:

  - One caption at a time, shown as plain text: a cue's markup never becomes elements.
  - Selectors: the player's `data-slot` attributes (`video-player`, `video-player-controls`…) replace its `data-dvltr-*`,
    and the player and its controls are named groups instead of an `application` and a `toolbar`. The menus are ui-sdk
    menus, with arrow keys, typeahead and Escape, and `menuitemradio` items.
  - Keyboard: K plays or pauses. The seek bar and the volume slider keep their own arrow keys (a second on the seek
    bar, Page Up and Page Down 10 seconds); elsewhere in the player the arrows still seek 10 seconds and change the
    volume. C turns captions on to `defaultCaption`, or the first track.
  - A new `token` prop applies without rebuilding hls.js (a token inside `src` makes a new source, which loads anew),
    and only caption files on the video's own origin get it.
    `initialTime` applies once per source.
  - `createAgent()` snapshots now include the player.

  `@devultur/react` exports `createVideoPlayerController`, `loadStoryboard` and the player's option and state types from
  its root, and marks the root `"use client"`: a Server Component renders its components, and server code imports the
  helpers (`formatTime`, `computeOutputSize`…) from `@devultur/primitives`, added to the app's own dependencies. hls.js is
  no longer one of its dependencies: the player's primitive loads it, only for an HLS source. The stylesheet adds the big
  play button (`--dvltr-big-play-size`) and a `video-player-spacer` that pushes the menus and fullscreen to the end of the
  controls' row.

- [#93](https://github.com/devultur/devultur/pull/93) [`ccc7f82`](https://github.com/devultur/devultur/commit/ccc7f82f56a09ed5a109f52dc781c1c0910e4869) Thanks [@demarchenac](https://github.com/demarchenac)! - An upload zone as parts: `@devultur/react/upload-zone` (`UploadZone`, `UploadZoneDropzone`, `UploadZoneTrigger`,
  `UploadZoneList`, `UploadZoneItem`, `UploadZoneItemProgress`, `UploadZoneItemCancel`, `UploadZoneItemRetry`,
  `UploadZoneItemRemove`)
  on the new `uploadZone` primitive. ui-sdk's file input takes the files (picker, drops, pastes, `accept`, size and count
  checks, announcements); the zone uploads them a few at a time with `getUploadUrl`, shows each one's progress, and
  cancels, retries with a fresh URL, or removes one. An agent sees every upload and can cancel, retry or remove it.
  `@devultur/convex/locales/es` and `es-formal` export Spanish `uploadZoneLabels` and `transcriptLabels`.

- [#84](https://github.com/devultur/devultur/pull/84) [`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66) Thanks [@demarchenac](https://github.com/demarchenac)! - A `webhook.test` event to check a webhook endpoint. `sendTestWebhook(context, { scope? })` from `@devultur/self-host`
  sends one right away (never queued, whatever `events` the webhook lists) and returns its delivery record, also handed to
  `onWebhookDelivery`. `isWebhookTestEvent` and `WEBHOOK_TEST_EVENT` come from `@devultur/core`; `handleWebhook` and the
  Convex component acknowledge the event and apply nothing.

### Patch Changes

- [#62](https://github.com/devultur/devultur/pull/62) [`db010e3`](https://github.com/devultur/devultur/commit/db010e325e0b86de4a52868efbbd3478e0c7358a) Thanks [@demarchenac](https://github.com/demarchenac)! - Move `useDevultur`, `useDevulturApi` and `useDevulturProgress`, with their error messages and
  `DevulturCapabilityError`, out of the contexts' chunk. An app that imports only `useCanDeliver` or
  `useDevulturOptional` from `@devultur/convex/react/hooks` and lazy-loads `@devultur/convex/react` now loads about
  0.14 kB gzip of Devultur code first, down from 0.42 kB. The public API, the error types and their messages are
  unchanged.
- Updated dependencies [[`7f51a28`](https://github.com/devultur/devultur/commit/7f51a2886ef2394d10a03ee16ae5abfa8d420f68), [`f41ab33`](https://github.com/devultur/devultur/commit/f41ab33a40c2bf4a9cde83c5c01d6f962a5eb042), [`fd63fcc`](https://github.com/devultur/devultur/commit/fd63fcc27379dad55697bf0aed7d652b35a7ae0b), [`24d6efe`](https://github.com/devultur/devultur/commit/24d6efe21b02cb2068709a4948a42bdc2a03da59), [`888d150`](https://github.com/devultur/devultur/commit/888d150af8bb7593782bfdf2e94e013247757dc4), [`24670b1`](https://github.com/devultur/devultur/commit/24670b113ae90a13c7f8580089411b90c1aff80d), [`ccc7f82`](https://github.com/devultur/devultur/commit/ccc7f82f56a09ed5a109f52dc781c1c0910e4869), [`e7386e7`](https://github.com/devultur/devultur/commit/e7386e78e2d8a453d7f1f27cc82bc044b0261b15), [`9cefeaf`](https://github.com/devultur/devultur/commit/9cefeaf7f8bfda3c0fb2ef5113f5117d2d2338d3), [`1ef683f`](https://github.com/devultur/devultur/commit/1ef683f479da7e9cfe8b2ed0c9bc5d0b7b7c8169), [`8ca7dca`](https://github.com/devultur/devultur/commit/8ca7dca4caf2429983d9517ca3925f05e7ea2550), [`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66)]:
  - @devultur/react@1.8.0
  - @devultur/core@1.8.0

## 1.7.0

### Minor Changes

- [#65](https://github.com/devultur/devultur/pull/65) [`f51f17d`](https://github.com/devultur/devultur/commit/f51f17dc393c57993f35544a3445094b923847df) Thanks [@demarchenac](https://github.com/demarchenac)! - Apply the Worker's media lifecycle webhooks to the component's records.

  - The `/webhook` route also accepts signed requests, verified with the new optional `DEVULTUR_WEBHOOK_SECRET` env
    var (several space-separated during a rotation). The `DEVULTUR_SECRET` bearer keeps working for transcode and
    captions events.
  - `media.deleted` removes the record and its captions; `media.changed` sets the record's new `lock`, `etag` and
    `originalDeleted` fields. Each event is applied once (a new `processedEvents` table, pruned after 7 days by an hourly
    cron) and only when it's newer than the last one applied to the record and than the record itself.
  - `registerDevulturWebhook(http, components.devultur, { path, signingSecret?, onMediaDeleted?, onMediaChanged? })`
    registers the route in your app: it applies each event to the component, then runs your internal mutation; the event
    counts as handled only once that returns, so a failure or a crash in between is retried.
    `mediaDeletedEventValidator` and `mediaChangedEventValidator` validate its `{ event }`; a download grant's delete
    arrives with `reason: "grant"` and the grant's public id in `grantId`.
  - `devultur.missingKeys(ctx, keys)` returns the media ids with no record, to find dangling references.

### Patch Changes

- Updated dependencies [[`0ac0b0c`](https://github.com/devultur/devultur/commit/0ac0b0c13bb07848392f5494fbb6b5af2f710960)]:
  - @devultur/core@1.7.0
  - @devultur/react@1.7.0

## 1.6.1

### Patch Changes

- [#72](https://github.com/devultur/devultur/pull/72) [`882a171`](https://github.com/devultur/devultur/commit/882a171c7b4ae5cba0255d49cb0f2d39dc5da7db) Thanks [@demarchenac](https://github.com/demarchenac)! - A download link whose file was deleted answers `410 file_gone` instead of `404`: the link existed, its file doesn't (`@devultur/convex` labels the code in English and Spanish). Removes the reads of the field names renamed before 1.0 in download links and pending uploads (`callerContext`, `objectMetadata`), now that no link or pending upload written with them can still be alive, and two unused bindings in `useVideoPlayer`.

- Updated dependencies [[`882a171`](https://github.com/devultur/devultur/commit/882a171c7b4ae5cba0255d49cb0f2d39dc5da7db)]:
  - @devultur/react@1.6.1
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
  - @devultur/react@1.6.0

## 1.5.2

### Patch Changes

- [#60](https://github.com/devultur/devultur/pull/60) [`f12aef1`](https://github.com/devultur/devultur/commit/f12aef1e5f998560f0c9f54f21b44e9d728add51) Thanks [@demarchenac](https://github.com/demarchenac)! - A smaller shared chunk behind `@devultur/convex/react/hooks`, and `useCanDeliver()`.

  - The contexts and the hooks that only read them (`useDevultur`, `useDevulturOptional`, `useDevulturApi`, `useDevulturProgress`, `useCanDeliver`) now sit in a chunk of their own, apart from `useMediaUrl`, `useVideoProps` and `@devultur/core`'s URL helpers. An app that imports `useDevulturOptional` from `@devultur/convex/react/hooks` and lazy-loads `@devultur/convex/react` now loads 0.4 kB gzipped of devultur code up front instead of 3.2 kB (minified, with Rolldown). The contexts are still the same objects in both entries.
  - `useCanDeliver()`, from `@devultur/convex/react/hooks` and `@devultur/convex/react`, is `true` only under a provider with a non-empty `baseUrl`, where `useMediaUrl`, `useVideoProps` and `url()` can build URLs. `useDevulturOptional()` is non-null under a `<DevulturProvider>` without `baseUrl` too. A private media also needs the viewer token, which `tokenStatus` reports.

- Updated dependencies [[`f12aef1`](https://github.com/devultur/devultur/commit/f12aef1e5f998560f0c9f54f21b44e9d728add51)]:
  - @devultur/core@1.5.2
  - @devultur/react@1.5.2

## 1.5.1

### Patch Changes

- [#58](https://github.com/devultur/devultur/pull/58) [`34a247d`](https://github.com/devultur/devultur/commit/34a247da4d7c6c33fa82ca13ac16946c70f169d2) Thanks [@demarchenac](https://github.com/demarchenac)! - Shipped guides, a lightweight hooks entry, typed function results and Node-resolvable component imports.

  - Each package ships the guides its README links to, in `docs/guides/` (`@devultur/react` and `@devultur/convex` ship `video-player.md`). The READMEs name the shipped path next to the GitHub link.
  - `@devultur/convex/react/hooks` exports `DevulturContext`, `DevulturApiContext`, `DevulturProgressContext`, `useDevultur`, `useDevulturOptional`, `useDevulturApi`, `useDevulturProgress`, `useMediaUrl` and `useVideoProps` without the components or Convex's client: an app importing only `useDevulturOptional` from it bundles under 1 kB gzipped. They are the same objects `@devultur/convex/react` exports (which now exports the contexts too), so a provider from one fills the hooks of the other.
  - The functions `defineDevulturFunctions` and `Devultur.exposeApi` register return the component's results instead of `any`: `getMedia` is a `MediaDocument | null` (a `MediaRecord` with `_id` and `_creationTime`), `listMediaPage` and `searchMedia` a `PaginationResult<MediaDocument>`, and so on (`DevulturFunctionResults`). The `Devultur` methods that returned `any` are typed the same way. Arguments are unchanged. Nothing changes at runtime, but code that relied on `any` (an unguarded `null`, a field the record doesn't have, or an app type the results don't match) now fails to compile.
  - The compiled component (`dist/component`) imports its own modules with a `.js` extension, so convex-test runs it from `node_modules` without `server.deps.inline`.

- Updated dependencies [[`34a247d`](https://github.com/devultur/devultur/commit/34a247da4d7c6c33fa82ca13ac16946c70f169d2)]:
  - @devultur/core@1.5.1
  - @devultur/react@1.5.1

## 1.5.0

### Minor Changes

- [#56](https://github.com/devultur/devultur/pull/56) [`7a67982`](https://github.com/devultur/devultur/commit/7a6798291c5ce666782c7543f1d7b0f40a287128) Thanks [@demarchenac](https://github.com/demarchenac)! - - `<DevulturViewerProvider>` takes no `issueViewerToken` when every media is public: it then needs no Convex client and issues nothing. With an action it still issues the token as soon as it mounts; `lazyToken` issues it only once a private media is shown, and `useDevultur().requestToken()` asks for it from code that reads `token` itself.
  - `config.upload.visibility` sets the visibility of an upload whose caller passes none. A guard can return `rewrite: { name, args }` to rewrite the caller's arguments on the server, typed for the named operation; it wins over the browser's arguments, which win over the config's default.
  - `<VideoPlayer labels>` replaces any of the player's strings (`VideoPlayerLabels`, `defaultVideoPlayerLabels`), and so does the `labels` prop of each control. `@devultur/convex/locales/es` and `locales/es-formal` export `videoPlayerLabels`.
  - `<Preview metrics>` passes `metrics` to a video's player, and a private video shows `loading` until its viewer token is issued instead of a refused first request.
  - `useDevulturOptional()` returns the provider's value, or `null` outside a provider instead of throwing.
  - The docs describe the player's playback metrics: on by default, anonymous, no cookies, what each beacon carries and where it goes, and `metrics={false}` to turn them off.

### Patch Changes

- Updated dependencies [[`7a67982`](https://github.com/devultur/devultur/commit/7a6798291c5ce666782c7543f1d7b0f40a287128)]:
  - @devultur/react@1.5.0
  - @devultur/core@1.5.0

## 1.4.3

### Patch Changes

- [#54](https://github.com/devultur/devultur/pull/54) [`7113e9a`](https://github.com/devultur/devultur/commit/7113e9a19bd4e73523678d0f2d473382f3b0a0dd) Thanks [@demarchenac](https://github.com/demarchenac)! - Tree-shakeable entry, aligned types and self-contained source maps.

  - `@devultur/convex` and `@devultur/react` declare `"sideEffects": false`, and `MediaPicker` is built in one pure expression, so an app that imports only `<Image>` from `@devultur/convex/react` no longer bundles the picker, the library, `usePaginatedQuery` or the video player.
  - `DevulturViewerProvider` and `DevulturProvider` accept the `issueViewerToken` that `defineDevulturFunctions` and `exposeApi` generate (its `sessionSecret` is optional).
  - The `Devultur` methods take any ctx with the runner they call, and the guard's ctx is of any data model, so an app's `GenericActionCtx<DataModel>` (and its query and mutation ctx) no longer fails with TS2345.
  - `MediaRecord` is inferred from the component's schema, so it now has `failureReason`, `retriable`, `posterUrls`, `renditions`, `hasAudio` and `transcodeProgress.phase`.
  - The component's source maps embed their sources, so test runners no longer warn about missing files.

- Updated dependencies [[`7113e9a`](https://github.com/devultur/devultur/commit/7113e9a19bd4e73523678d0f2d473382f3b0a0dd)]:
  - @devultur/react@1.4.3
  - @devultur/core@1.4.3

## 1.4.2

### Patch Changes

- [#52](https://github.com/devultur/devultur/pull/52) [`5f24775`](https://github.com/devultur/devultur/commit/5f2477547adb119454e05cd0b060133777b8ec71) Thanks [@demarchenac](https://github.com/demarchenac)! - Add `@devultur/convex/locales/es-formal`: formal Spanish («usted») under the same names as `locales/es`, which now
  also exports `previewLabels`. `<Preview>`'s function `fallback` now always receives a `MediaFetchError`, never
  `null`: `page_cap` (with `details: { shown, total }`) for the link after the `maxPages` note, `render_failed` when
  pdf.js can't open a PDF or a video can't be played, and `http_error` without `status` for a network failure. Both
  codes have English and Spanish labels.
- Updated dependencies []:
  - @devultur/core@1.4.2
  - @devultur/react@1.4.2

## 1.4.1

### Patch Changes

- Updated dependencies [[`0fb3251`](https://github.com/devultur/devultur/commit/0fb3251b16689ee3558b793b7d4bb2dfb64bc051)]:
  - @devultur/core@1.4.1
  - @devultur/react@1.4.1

## 1.4.0

### Minor Changes

- [#46](https://github.com/devultur/devultur/pull/46) [`928e1ac`](https://github.com/devultur/devultur/commit/928e1ac9ef3aca7ee398fa88ca6e1f2dfbaab648) Thanks [@demarchenac](https://github.com/demarchenac)! - Document link, attachment card and responsive images.

  - `<DocumentLink media download? labels?>`: a link to a file, named by its `title` or filename. Public files link to
    their delivery URL; private files download through the session-header fetch `<DownloadLink>` uses.
  - `<AttachmentCard media onOpen? preview? labels? locale?>`: an accessible `<article>` with an icon by type, the name,
    type, size, a PDF's page count or a duration, a download link and an optional "Open preview" button that calls
    `onOpen`. Labels and formatters are English by default (`defaultAttachmentLabels`, `formatFileSize`,
    `formatDuration`); Spanish ones ship as `attachmentLabels` in `@devultur/convex/locales/es`.
  - `<Image widths sizes>` builds a `srcset` from the Worker's transforms for public images, defaults to
    `loading="lazy"` and `decoding="async"`, and fetches one width for private images (the largest up to twice the
    width `sizes` gives it). Without `widths`, `<Image>` is unchanged, and an explicit `srcSet` is passed through and
    wins over the one `widths` builds.

- [#43](https://github.com/devultur/devultur/pull/43) [`b1fbdcc`](https://github.com/devultur/devultur/commit/b1fbdcc946d302a4ae14836ba1ec21e7e056b52d) Thanks [@demarchenac](https://github.com/demarchenac)! - Guard every exposed function and localize error messages.

  - `defineDevulturFunctions(devultur, { guard, visibility?, config? })` returns the same functions as
    `Devultur.exposeApi`, and each one awaits `guard(ctx, { name, kind, args })` before it runs. The guard throws to deny
    the call and may return `{ userId }`, which `issueViewerToken` uses as the viewer token's subject.
    `visibility: "internal"` registers internal functions. Each function keeps its argument and result types.
    `devultur-init` now writes `convex/devultur.ts` with a sign-in guard that returns the user's `userId`, and exports
    `listMediaPage` and `searchMedia` (`updateMediaMeta` stays commented out: editing is library-wide, so authorize it
    in the guard first). `exposeApi` is unchanged.
  - The progress functions (`saveProgress`, `loadProgress`, `markComplete`, `resetProgress`) act only for the guard's
    `userId`: another user's `userId` in their arguments is refused with `user_mismatch` (403), unless the guard returns
    `canActForOthers: true`. Without a guard's `userId`, the browser's is kept, as `exposeApi` does.
  - The component's `issueViewerToken` takes an optional `userId` (server-side only) for the token's subject.
  - `describeDevulturError(error, labels?)` turns a component refusal, a `DevulturApiError` or a `MediaFetchError` into a
    message. `devulturErrorLabels` is the typed English map over every stable code (`DevulturErrorCode`,
    `DEVULTUR_ERROR_CODES`), and `@devultur/convex/locales/es` exports the Spanish one.

- [#47](https://github.com/devultur/devultur/pull/47) [`6e7d669`](https://github.com/devultur/devultur/commit/6e7d669898cdaea86873cf137261dd615b423e8b) Thanks [@demarchenac](https://github.com/demarchenac)! - Search and browse the media library, and pick media from it.

  - `searchMedia({ search, type?, paginationOpts })` pages through the records whose title or filename matches, on the
    `search_text` index, optionally of one type; a blank search lists newest first. In `defineDevulturFunctions`
    (guarded) and `Devultur.exposeApi`, and `devultur.searchMedia(ctx, args)` from your server.
  - `devultur.backfillSearchText(ctx, { batchSize? })` (or `npx convex run --component devultur
library:backfillSearchText`) gives records from before 1.4.0 their `searchText`, in self-scheduling batches. Any
    write to such a record also fills it.
  - `useMediaLibrary({ type?, search?, pageSize? })` from `@devultur/convex/react`: `usePaginatedQuery` over
    `listMediaPage` and `searchMedia`, with the search debounced 250 ms and pagination reset on a new query.
  - `<MediaLibrary onSelect>`: a searchable, keyboard-navigable grid (listbox, roving tab stop, arrow keys, Home, End)
    with a type filter, image thumbnails, icons, loading, empty and error states, `labels`, `selectable`,
    `renderItem`, opt-in `pdfThumbnails`, class names and `--devultur-library-*` custom properties.
  - `useDevulturApi()` returns the `api` passed to `<DevulturProvider>`, whose `DevulturApi` type gains
    `listMediaPage` and `searchMedia`.
  - `<MediaLibrary>` takes `selectedKeys` (a controlled selection), `multiple` (`aria-multiselectable`) and `filter`.
  - `<MediaPicker value? onChange accept? type? multiple? labels?>`: uploads (per-file progress, cancel, retry and
    errors through `describeDevulturError`), browses the library and shows the selection (`<AttachmentCard>` with an
    inline `<Preview>`), returning `DevulturMedia` references; a new upload is selected, and under a
    `PdfPreviewProvider` with pdf.js a PDF's `pageCount` is read before it uploads. `accept` filters the uploads and the
    library. No dialog of its own: lay out `MediaPicker.Upload`, `.Library` and `.Selection`, or pass a render prop
    (`useMediaPicker()` gives the same state). A polite live region announces uploads and selections, and focus moves
    to the selection after an upload or a removal. `defaultMediaPickerLabels` in English; `mediaPickerLabels` and
    `mediaLibraryLabels` in `@devultur/convex/locales/es`.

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

- [#49](https://github.com/devultur/devultur/pull/49) [`ccd8383`](https://github.com/devultur/devultur/commit/ccd83837e24f2eb08d5b55cfe155a7a2e4b7ffd2) Thanks [@demarchenac](https://github.com/demarchenac)! - Display-only provider and visible viewer token errors.

  - `<DevulturViewerProvider baseUrl issueViewerToken tokenArgs?>` from `@devultur/convex/react`: for apps that only show
    media. It issues and renews the viewer token like `<DevulturProvider>` and needs no upload or delete actions.
    `useDevultur().upload`, `uploadUrl` and `deleteMedia`, and the hooks that need the `api` (`useDevulturApi`,
    `useMediaUpload`, `<MediaLibrary>`, `<MediaPicker>`), throw a `DevulturCapabilityError` with the code
    `capability_unavailable`. `<DevulturProvider>` is unchanged.
  - `useDevultur()` gains `tokenStatus` (`"idle" | "loading" | "ready" | "error"`), `tokenError` and `retryToken()`. A
    viewer token action that throws or returns no token puts the status in `"error"`; it isn't retried until
    `retryToken()`.
  - While the token is in error, private media fails at once with the `MediaFetchError` code `token_unavailable`
    instead of loading: `useMediaObjectUrl`, `<Preview>` (its `fallback` receives it), `<PdfThumbnail>` (its
    `fallback`), `<Image>` (its `fallback`, and the new `onLoadError`) and `<DownloadLink>` (the new
    `onDownloadError`). They load once `retryToken()` gets a token.
  - `<VideoPlayer onError>` from `@devultur/react` reports a playlist or segment that couldn't load (a 401, or an error
    hls.js can't recover from) as a `VideoPlayerError` (`status`, `code`, `fatal`, `details`). `<Preview>`'s video
    re-issues the token once on a `session_mismatch`, then renders its `fallback` with `session_mismatch` or
    `token_unavailable`.
  - `token_unavailable` and `capability_unavailable` have English and Spanish messages in `describeDevulturError`'s
    labels, and `<Preview>`'s default labels cover `token_unavailable` and `session_mismatch`.

### Patch Changes

- Updated dependencies [[`d4caa15`](https://github.com/devultur/devultur/commit/d4caa159ef2f45defc75a3f3e93f7ef4e18c225f), [`ccd8383`](https://github.com/devultur/devultur/commit/ccd83837e24f2eb08d5b55cfe155a7a2e4b7ffd2)]:
  - @devultur/core@1.4.0
  - @devultur/react@1.4.0

## 1.3.2

### Patch Changes

- [#41](https://github.com/devultur/devultur/pull/41) [`6eb48ad`](https://github.com/devultur/devultur/commit/6eb48ad79e3ba5c5d87ac94381771eccea22a52f) Thanks [@demarchenac](https://github.com/demarchenac)! - `DevulturProvider` takes `tokenArgs`, extra arguments sent with `sessionSecret` on every viewer token issuance (first,
  renewal and re-issue). When they change by value, the provider drops the current token and issues a new one, and a
  response for the previous arguments is ignored. `issueViewerToken` lets an app pass its own token action in place of
  `api.issueViewerToken`, for example one that checks access to a workspace before issuing.
- Updated dependencies []:
  - @devultur/core@1.3.2
  - @devultur/react@1.3.2

## 1.3.1

### Patch Changes

- [#39](https://github.com/devultur/devultur/pull/39) [`7478775`](https://github.com/devultur/devultur/commit/7478775e924357a7553bbc66f6a16d6b0da530f3) Thanks [@demarchenac](https://github.com/demarchenac)! - `<Preview>`, `<PdfThumbnail>` and `PdfPreviewProvider` take `labels` (`Partial<PreviewLabels>`), so every string a
  preview shows or announces can be localized: the PDF document and page names, the loading announcement, the page-cap
  note, the default fallback's link text and per-error `title`, and the thumbnail's name. A component's `labels` win over
  the provider's, which win over `defaultPreviewLabels` (English). `<Preview>`'s `fallback` can also be a function of the
  `MediaFetchError` that caused it (`unsupported_type` when the type doesn't preview inline, `null` when no fetch was
  refused). Without `loading`, a visually hidden `role="status"` now announces `labels.loading`.
- Updated dependencies []:
  - @devultur/core@1.3.1
  - @devultur/react@1.3.1

## 1.3.0

### Minor Changes

- [#34](https://github.com/devultur/devultur/pull/34) [`54b4667`](https://github.com/devultur/devultur/commit/54b4667585ebf79e79f70e698702f9410c6c312e) Thanks [@demarchenac](https://github.com/demarchenac)! - Render PDF previews with pdf.js. Under a `PdfPreviewProvider` (with `loadPdfjs` from the new `@devultur/convex/pdfjs`
  entry, or any loader), `<Preview>` draws PDFs on `<canvas>` pages with the pdf.js legacy build: pages render lazily as
  they near the viewport, within a 5,242,880-pixel canvas cap on mobile, from the bytes of the verified fetch (pdf.js
  never gets a URL), with `enableScripting: false`, at most `maxPages` pages (default 500), and each page's text for screen readers. `pdfWorkerSrc` (or the
  provider's `workerSrc`) sets the worker. Without pdf.js, PDFs keep rendering in an `<iframe>`. New `<PdfThumbnail>`
  draws page 1 on a small canvas, fetching only once visible. `pdfjs-dist >=6.2.108` is an optional peer dependency.

- [#32](https://github.com/devultur/devultur/pull/32) [`dd5ba94`](https://github.com/devultur/devultur/commit/dd5ba94825a5aca1134f7ffd1bf3ca2fa89a7eaa) Thanks [@demarchenac](https://github.com/demarchenac)! - Preview media inline. `useMediaObjectUrl(media, { enabled, maxBytes, contentType })` fetches a private file with the
  session header into an object URL (one token re-issue on a 401 `session_mismatch`, revoked on media change and
  unmount, aborted in flight); with `contentType`, public media is fetched and verified too. `<Preview media>` renders
  images, PDFs, audio, text and video by content type from an allowlist (50 MiB default cap for binary previews), never
  frames an unverified URL, and falls back to a `<DownloadLink>` for anything else, including HTML, SVG and XML.

  `<Image>` with private media now waits for the first viewer token, and after a token re-issue fetches once (the 401
  and one retry) instead of fetching again when the token changes.

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.0
  - @devultur/react@1.3.0

## 1.2.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.2.0
  - @devultur/react@1.2.0

## 1.1.0

### Minor Changes

- [#20](https://github.com/devultur/devultur/pull/20) [`4bb7223`](https://github.com/devultur/devultur/commit/4bb722383ee58ecd123db448fc487638c46f3e21) Thanks [@demarchenac](https://github.com/demarchenac)! - Typed object lock client.

  - `createWorkerClient(...).lock` has `get`, `set`, `hold`, `release`, and `holdAll` / `releaseAll`, async iterators that follow the cursor or split a long key list into pages.
  - `createUploadUrl`, `uploadFile`, `uploads.uploadAsset` and `uploads.createToken` accept `lock` / `hold`.
  - The router refuses a lock in direct-storage mode, since a presigned PUT can't enforce one.
  - Refusals surface as `DevulturApiError` with `code` and `details`.
  - The types are re-exported from `@devultur/server`.
  - `@devultur/convex` adds `lock` / `hold` to the component's `createUploadUrl`, plus server-only component actions `lock.getLock`, `lock.setLock`, `lock.setHold` and `lock.releaseHold` (keys only).
  - The `Devultur` class gains `createUploadUrl`, `getLock`, `setLock`, `setHold` and `releaseHold`, and `exposeApi` takes a config-level `upload.lock`.

  **Behavior change in `@devultur/convex`:** when the Worker refuses a request, every component action now throws a `ConvexError` with `data: { code, message, status, details? }`. Before, it threw a plain `Error`. Apps can read `error.data.code` (for example `retention_active` or `lock_conflict`) across the component boundary, or use the new `isDevulturError` / `devulturErrorOf` helpers. Code that matched on `error.message` should switch to `data.code`.

### Patch Changes

- [#24](https://github.com/devultur/devultur/pull/24) [`7c3f197`](https://github.com/devultur/devultur/commit/7c3f197f67b8f8254b2376c7f7f8b6fac3659dc8) Thanks [@demarchenac](https://github.com/demarchenac)! - Every upload is recorded in the Convex component, and `upload()` reports its progress.
  - `listMedia` lists images and files too, not only videos: a new `confirmUpload` action (`devultur.confirmUpload(ctx, { key })`, and in `Devultur.exposeApi`) records an upload once the Worker finds its bytes, and `createUploadUrl` schedules the same check for 25 hours later, for uploads nobody confirmed. An abandoned upload is never recorded. Filter with `listMedia({ type: "image" | "video" | "file" })`; `devultur.listMedia(ctx)` and `mediaFromRecord(record)` turn rows into `DevulturMedia` references.
  - `listMediaPage({ type?, paginationOpts })` pages the library newest first on a new `by_type` index (`devultur.listMediaPage(ctx, ...)`, and in `Devultur.exposeApi`). `listMedia` is unchanged and unbounded.
  - Media records gain optional `visibility`, `objectKey`, `width` and `height` fields. Existing records stay valid: nothing to migrate.
  - `deleteMedia` drops an image's or a file's record once the Worker deleted the object. `createMedia` is idempotent per key.
  - `useDevultur().upload(file, { onProgress, signal })` reports `{ loadedBytes, totalBytes, fraction }` of the PUT (XHR, in parts for large files), can be aborted, confirms the upload when the provider's `api` has `confirmUpload`, and resolves to a `DevulturMedia` carrying the uploaded `key`. `useMediaUpload` confirms too and sets `key` as well.
  - `DevulturMedia` and `dv.media()` gain an optional `key` (the uploaded object's key). References stored without it stay valid; delivery paths never read it.
  - `uploadFileWithProgress` from `@devultur/react` takes `onBytes` for the same byte progress.
- Updated dependencies [[`7c3f197`](https://github.com/devultur/devultur/commit/7c3f197f67b8f8254b2376c7f7f8b6fac3659dc8), [`4bb7223`](https://github.com/devultur/devultur/commit/4bb722383ee58ecd123db448fc487638c46f3e21), [`240b366`](https://github.com/devultur/devultur/commit/240b366d7b5134bca0927d7b7a4d885ad088d879), [`def83a3`](https://github.com/devultur/devultur/commit/def83a364ad03b1397805d6488af33bbf7a93252), [`54796f4`](https://github.com/devultur/devultur/commit/54796f4bf7f18ee7d510928552c7357649523f32)]:
  - @devultur/core@1.1.0
  - @devultur/react@1.1.0

## 1.0.3

### Patch Changes

- [#12](https://github.com/devultur/devultur/pull/12) [`1f6cc5a`](https://github.com/devultur/devultur/commit/1f6cc5a6982aed728b1e8c1b1d8299e7bf7e6252) Thanks [@demarchenac](https://github.com/demarchenac)! - Fix three gaps in the Convex component, and the same captioning bug in core:

  - Regenerate the component's `_generated` code: `ComponentApi` now matches the component's functions
    (`createUploadUrl` and `deleteVideo` take `visibility`, `updateMedia` takes `failureReason`, `retriable` and the
    `queued` status). A test now fails when `_generated` drifts from the source; `pnpm --filter @devultur/convex codegen`
    regenerates it.
  - A video transcoded without captions no longer stays in `captioning`: `transcode.complete` goes straight to `ready`
    unless requested captions are still pending (tracked in the new `captionsPending` field). A failed captions request
    stops the wait too.
  - Document that the app must mount the component with an `httpPrefix` (`app.use(devultur, { httpPrefix: "/devultur/" })`)
    for Convex to serve its webhook route at `https://<deployment>.convex.site/devultur/webhook`; `devultur-init` warns
    when an existing mount lacks it.
  - `handleWebhook` in `@devultur/core` follows the same rule: `transcode.complete` goes to `ready` unless the record has
    `captionsPending: true` (set it when you request captions), and `captions.complete` clears it.

- Updated dependencies [[`1f6cc5a`](https://github.com/devultur/devultur/commit/1f6cc5a6982aed728b1e8c1b1d8299e7bf7e6252)]:
  - @devultur/core@1.0.3
  - @devultur/react@1.0.3

## 1.0.2

### Patch Changes

- [#9](https://github.com/devultur/devultur/pull/9) [`a73c6eb`](https://github.com/devultur/devultur/commit/a73c6ebff7ba73843931901b99236f409f2eb767) Thanks [@demarchenac](https://github.com/demarchenac)! - `devultur-init` now generates a `convex.config.ts` whose `defineApp()` declares `DEVULTUR_SECRET` and `DEVULTUR_API_URL`. Before, the generated config bound `app.env.DEVULTUR_SECRET` without declaring it, and Convex rejected it. When it patches an existing config that doesn't declare them, it prints the `env` to add.

- Updated dependencies []:
  - @devultur/core@1.0.2
  - @devultur/react@1.0.2

## 1.0.1

### Patch Changes

- [#1](https://github.com/devultur/devultur/pull/1) [`7c049c2`](https://github.com/devultur/devultur/commit/7c049c2b7613c2f7b01b92692e43c1150e025d11) Thanks [@demarchenac](https://github.com/demarchenac)! - Add a package description and keywords so the packages show up in npm search with a summary

- Updated dependencies [[`7c049c2`](https://github.com/devultur/devultur/commit/7c049c2b7613c2f7b01b92692e43c1150e025d11)]:
  - @devultur/core@1.0.1
  - @devultur/react@1.0.1
