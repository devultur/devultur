# @devultur/react

## 1.8.0

### Minor Changes

- [#92](https://github.com/devultur/devultur/pull/92) [`24670b1`](https://github.com/devultur/devultur/commit/24670b113ae90a13c7f8580089411b90c1aff80d) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcript as parts: `@devultur/react/transcript` (`Transcript`, `TranscriptCue`) on the new `transcript` primitive.
  It lists a video's captions as lines, marks the one playing and keeps it in view inside the list, and choosing a line
  seeks the video. Linked to a player by its controller, it shows the captions the player shows (or `locale`'s) from the
  file the player loads, with the same credentials; without one it takes `cues`, `currentTime` and `onSeek`. An agent
  sees the lines and the one playing and can `seekToCue(index)`. The video player's api adds `getState`, `subscribe` and
  `cuesFor(locale)`, which is what the transcript follows. The all-in-one `TranscriptPanel` is unchanged.

- [#93](https://github.com/devultur/devultur/pull/93) [`ccc7f82`](https://github.com/devultur/devultur/commit/ccc7f82f56a09ed5a109f52dc781c1c0910e4869) Thanks [@demarchenac](https://github.com/demarchenac)! - An upload zone as parts: `@devultur/react/upload-zone` (`UploadZone`, `UploadZoneDropzone`, `UploadZoneTrigger`,
  `UploadZoneList`, `UploadZoneItem`, `UploadZoneItemProgress`, `UploadZoneItemCancel`, `UploadZoneItemRetry`,
  `UploadZoneItemRemove`)
  on the new `uploadZone` primitive. ui-sdk's file input takes the files (picker, drops, pastes, `accept`, size and count
  checks, announcements); the zone uploads them a few at a time with `getUploadUrl`, shows each one's progress, and
  cancels, retries with a fresh URL, or removes one. An agent sees every upload and can cancel, retry or remove it.
  `@devultur/convex/locales/es` and `es-formal` export Spanish `uploadZoneLabels` and `transcriptLabels`. The
  all-in-one `UploadZone` is unchanged.

- [#90](https://github.com/devultur/devultur/pull/90) [`9cefeaf`](https://github.com/devultur/devultur/commit/9cefeaf7f8bfda3c0fb2ef5113f5117d2d2338d3) Thanks [@demarchenac](https://github.com/demarchenac)! - The video player parts reach the all-in-one player's features, except storyboard previews and playback metrics:
  captions (`captions`, `defaultCaption`, the `VideoPlayerCaption` overlay), quality, speed and captions menus built
  on ui-sdk menus, keyboard shortcuts on the focused player (Space/K, arrows, M, C, F), controls that hide while
  playing (`data-idle`), and a click on the video to play or pause. Left to the consumer: a big play button over the
  video, the previous caption kept under the current one, and `aspectRatio`. The parts' CSS variables take the all-in-one
  player's names (`--dvltr-text`, `--dvltr-bar-bg`, `--dvltr-track-bg`, `--dvltr-btn-size`…), so one theme fits both.
  Agents get `setCaptions` and see the `caption` showing.

- [#88](https://github.com/devultur/devultur/pull/88) [`1ef683f`](https://github.com/devultur/devultur/commit/1ef683f479da7e9cfe8b2ed0c9bc5d0b7b7c8169) Thanks [@demarchenac](https://github.com/demarchenac)! - The video player as a primitive and as parts. `@devultur/primitives` adds `videoPlayer` (built on ui-sdk's core: its
  state mirrors the `<video>`, its actions drive it) with `createVideoPlayerController`, and `styles.css`, a default look
  in the `devultur` cascade layer themed with `--dvltr-*` variables. `@devultur/react/video-player` renders it as parts
  (`VideoPlayer`, `VideoPlayerVideo`, `VideoPlayerControls`, `VideoPlayerPlay`, `VideoPlayerSeek`, `VideoPlayerTime`,
  `VideoPlayerMute`, `VideoPlayerVolume`, `VideoPlayerFullscreen`), seek and volume as accessible sliders.
  `@devultur/react/agent` creates ui-sdk's agent bridge: an agent sees the player's state and can play, pause, seek and
  change speed, quality, volume and fullscreen. The all-in-one `VideoPlayer` no longer sends the viewer token or the
  session secret to URLs on another origin than the playlist's (segments or keys served elsewhere get neither).

- [#91](https://github.com/devultur/devultur/pull/91) [`8ca7dca`](https://github.com/devultur/devultur/commit/8ca7dca4caf2429983d9517ca3925f05e7ea2550) Thanks [@demarchenac](https://github.com/demarchenac)! - The video player parts take `storyboard` and `metrics`, like the all-in-one player. With a storyboard, the seek bar
  previews the frame under the pointer (`VideoPlayerSeekPreview`, inside `VideoPlayerSeek`); the primitive writes the
  frame as `--dvltr-preview-*` CSS variables, so any adapter's markup gets it. Playback metrics are on for Devultur
  delivery URLs, from the element and hls.js alike, and `metrics: false` turns them off. `@devultur/primitives` also
  exports `loadStoryboard` and `attachPlaybackMetrics` for players of your own. The all-in-one player's
  `useStoryboard` now loads through `loadStoryboard`: it stops its requests when the storyboard changes or the player
  goes, the session secret only goes to sprite sheets on the storyboard's own origin, and with the new `videoSrc` (which
  the all-in-one player passes) the token and secret only go to a storyboard on the video's origin.

### Patch Changes

- [#87](https://github.com/devultur/devultur/pull/87) [`f41ab33`](https://github.com/devultur/devultur/commit/f41ab33a40c2bf4a9cde83c5c01d6f962a5eb042) Thanks [@demarchenac](https://github.com/demarchenac)! - New package `@devultur/primitives`: the media UI without a framework (HLS errors, captions and storyboard parsing,
  uploads with progress, cropped image baking, playback metrics, labels). `@devultur/react` now builds on it and
  re-exports the same names, so nothing changes for React apps.
- Updated dependencies [[`f41ab33`](https://github.com/devultur/devultur/commit/f41ab33a40c2bf4a9cde83c5c01d6f962a5eb042), [`24670b1`](https://github.com/devultur/devultur/commit/24670b113ae90a13c7f8580089411b90c1aff80d), [`ccc7f82`](https://github.com/devultur/devultur/commit/ccc7f82f56a09ed5a109f52dc781c1c0910e4869), [`9cefeaf`](https://github.com/devultur/devultur/commit/9cefeaf7f8bfda3c0fb2ef5113f5117d2d2338d3), [`1ef683f`](https://github.com/devultur/devultur/commit/1ef683f479da7e9cfe8b2ed0c9bc5d0b7b7c8169), [`8ca7dca`](https://github.com/devultur/devultur/commit/8ca7dca4caf2429983d9517ca3925f05e7ea2550), [`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66)]:
  - @devultur/primitives@1.8.0
  - @devultur/core@1.8.0

## 1.7.0

### Patch Changes

- Updated dependencies [[`0ac0b0c`](https://github.com/devultur/devultur/commit/0ac0b0c13bb07848392f5494fbb6b5af2f710960)]:
  - @devultur/core@1.7.0

## 1.6.1

### Patch Changes

- [#72](https://github.com/devultur/devultur/pull/72) [`882a171`](https://github.com/devultur/devultur/commit/882a171c7b4ae5cba0255d49cb0f2d39dc5da7db) Thanks [@demarchenac](https://github.com/demarchenac)! - A download link whose file was deleted answers `410 file_gone` instead of `404`: the link existed, its file doesn't (`@devultur/convex` labels the code in English and Spanish). Removes the reads of the field names renamed before 1.0 in download links and pending uploads (`callerContext`, `objectMetadata`), now that no link or pending upload written with them can still be alive, and two unused bindings in `useVideoPlayer`.

- Updated dependencies []:
  - @devultur/core@1.6.1

## 1.6.0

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

### Minor Changes

- [#56](https://github.com/devultur/devultur/pull/56) [`7a67982`](https://github.com/devultur/devultur/commit/7a6798291c5ce666782c7543f1d7b0f40a287128) Thanks [@demarchenac](https://github.com/demarchenac)! - - `<DevulturViewerProvider>` takes no `issueViewerToken` when every media is public: it then needs no Convex client and issues nothing. With an action it still issues the token as soon as it mounts; `lazyToken` issues it only once a private media is shown, and `useDevultur().requestToken()` asks for it from code that reads `token` itself.
  - `config.upload.visibility` sets the visibility of an upload whose caller passes none. A guard can return `rewrite: { name, args }` to rewrite the caller's arguments on the server, typed for the named operation; it wins over the browser's arguments, which win over the config's default.
  - `<VideoPlayer labels>` replaces any of the player's strings (`VideoPlayerLabels`, `defaultVideoPlayerLabels`), and so does the `labels` prop of each control. `@devultur/convex/locales/es` and `locales/es-formal` export `videoPlayerLabels`.
  - `<Preview metrics>` passes `metrics` to a video's player, and a private video shows `loading` until its viewer token is issued instead of a refused first request.
  - `useDevulturOptional()` returns the provider's value, or `null` outside a provider instead of throwing.
  - The docs describe the player's playback metrics: on by default, anonymous, no cookies, what each beacon carries and where it goes, and `metrics={false}` to turn them off.

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.5.0

## 1.4.3

### Patch Changes

- [#54](https://github.com/devultur/devultur/pull/54) [`7113e9a`](https://github.com/devultur/devultur/commit/7113e9a19bd4e73523678d0f2d473382f3b0a0dd) Thanks [@demarchenac](https://github.com/demarchenac)! - Tree-shakeable entry, aligned types and self-contained source maps.

  - `@devultur/convex` and `@devultur/react` declare `"sideEffects": false`, and `MediaPicker` is built in one pure expression, so an app that imports only `<Image>` from `@devultur/convex/react` no longer bundles the picker, the library, `usePaginatedQuery` or the video player.
  - `DevulturViewerProvider` and `DevulturProvider` accept the `issueViewerToken` that `defineDevulturFunctions` and `exposeApi` generate (its `sessionSecret` is optional).
  - The `Devultur` methods take any ctx with the runner they call, and the guard's ctx is of any data model, so an app's `GenericActionCtx<DataModel>` (and its query and mutation ctx) no longer fails with TS2345.
  - `MediaRecord` is inferred from the component's schema, so it now has `failureReason`, `retriable`, `posterUrls`, `renditions`, `hasAudio` and `transcodeProgress.phase`.
  - The component's source maps embed their sources, so test runners no longer warn about missing files.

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

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.0

## 1.2.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.2.0

## 1.1.0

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
