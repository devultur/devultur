# @devultur/react

## 1.18.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.1
  - @devultur/primitives@1.18.1

## 1.18.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.0
  - @devultur/primitives@1.18.0

## 1.17.3

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.3
  - @devultur/primitives@1.17.3

## 1.17.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.2
  - @devultur/primitives@1.17.2

## 1.17.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.1
  - @devultur/primitives@1.17.1

## 1.17.0

### Patch Changes

- Updated dependencies [[`0f71a56`](https://github.com/devultur/devultur/commit/0f71a56c39031eb7954fa1274b8df420c5bba630)]:
  - @devultur/core@1.17.0
  - @devultur/primitives@1.17.0

## 1.16.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.16.0
  - @devultur/primitives@1.16.0

## 1.15.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.15.1
  - @devultur/primitives@1.15.1

## 1.15.0

### Patch Changes

- Updated dependencies [[`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59)]:
  - @devultur/core@1.15.0
  - @devultur/primitives@1.15.0

## 1.14.1

### Patch Changes

- Updated dependencies [[`b1600a4`](https://github.com/devultur/devultur/commit/b1600a4ba6e6d2c4a336fa98129cfc0f54093ca2)]:
  - @devultur/core@1.14.1
  - @devultur/primitives@1.14.1

## 1.14.0

### Patch Changes

- Updated dependencies [[`ca5f566`](https://github.com/devultur/devultur/commit/ca5f566c31cc0357e329dcc45f62f2e9428eeba1), [`ca9e8e7`](https://github.com/devultur/devultur/commit/ca9e8e756b0d400f80c16be6b1ef963b8fc5a26f)]:
  - @devultur/core@1.14.0
  - @devultur/primitives@1.14.0

## 1.13.0

### Patch Changes

- Updated dependencies [[`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0), [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51)]:
  - @devultur/core@1.13.0
  - @devultur/primitives@1.13.0

## 1.12.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.12.1
  - @devultur/primitives@1.12.1

## 1.12.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.12.0
  - @devultur/primitives@1.12.0

## 1.11.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.11.2
  - @devultur/primitives@1.11.2

## 1.11.1

### Patch Changes

- Updated dependencies [[`0818749`](https://github.com/devultur/devultur/commit/08187497d641e8e9e390ceddda3e2f623fa7912f)]:
  - @devultur/core@1.11.1
  - @devultur/primitives@1.11.1

## 1.11.0

### Patch Changes

- [#117](https://github.com/devultur/devultur/pull/117) [`f8df43d`](https://github.com/devultur/devultur/commit/f8df43db0ee648e595063069fb93819103d33653) Thanks [@demarchenac](https://github.com/demarchenac)! - Fix the URLs of `useVideoProcessing`. For the keys that uploads return (`private/video/{id}/raw/…`), `playlistUrl`,
  `thumbnailUrl` and `vttUrls` pointed to a video called "video". They now point to the outputs of that video, in its own
  visibility. The hook also stopped following the video, and could render without end, when the app passed a new client on
  every render. `MediaRouterLike`, the client the hook takes, is now exported, and its page shows how to write one.
- Updated dependencies []:
  - @devultur/core@1.11.0
  - @devultur/primitives@1.11.0

## 1.10.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.10.1
  - @devultur/primitives@1.10.1

## 1.10.0

### Patch Changes

- Updated dependencies [[`f839cd2`](https://github.com/devultur/devultur/commit/f839cd2522d691e87b1c3b25513e31b7a594b2ae)]:
  - @devultur/core@1.10.0
  - @devultur/primitives@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [[`e643662`](https://github.com/devultur/devultur/commit/e643662b35b0fe5064f18dd60a8967f348b03b23)]:
  - @devultur/core@1.9.0
  - @devultur/primitives@1.9.0

## 1.8.1

### Patch Changes

- Updated dependencies [[`aac0438`](https://github.com/devultur/devultur/commit/aac0438c84f90f20bbb579af5824d13e2548cec2)]:
  - @devultur/core@1.8.1
  - @devultur/primitives@1.8.1

## 1.8.0

### Minor Changes

- [#95](https://github.com/devultur/devultur/pull/95) [`7f51a28`](https://github.com/devultur/devultur/commit/7f51a2886ef2394d10a03ee16ae5abfa8d420f68) Thanks [@demarchenac](https://github.com/demarchenac)! - An image cropper as parts: `@devultur/react/image-cropper` (`ImageCropper`, `ImageCropperViewport`,
  `ImageCropperImage`, `ImageCropperSelection`, `ImageCropperGrid`, `ImageCropperHandle`, `ImageCropperZoom`,
  `ImageCropperRotate`, `ImageCropperFlip`, `ImageCropperConfirm`) on ui-sdk's image cropper, which moves and resizes
  the selection or pans and zooms the image under it (`mode="frame"`), with the keyboard, a pinch or the wheel, and
  turns and flips the image. The root takes the picked file, or a URL, as its `src`. `ImageCropperConfirm` bakes the
  crop into a file for `onCrop`, on the new `imageCropperConfirm` primitive: one confirm at a time, kept `pending`,
  which an agent waits for, until a Promise `onCrop` returns, like an upload's, settles; `onReject("too_small")` for
  an image narrower than `minWidth`; and `onError`. An agent can crop and confirm.

  `bakeCroppedImage` now cuts with ui-sdk's `cropImage`: it takes the crop's `rotation`, `flipX` and `flipY`, a
  `shape: "circle"` that keeps the corners clear, a URL as well as a file, and an SVG, and names the file for what the
  browser wrote, PNG where it can't write WebP. `CropRect` is ui-sdk's `ImageCrop`, so a crop from before still works.

- [#99](https://github.com/devultur/devultur/pull/99) [`fd63fcc`](https://github.com/devultur/devultur/commit/fd63fcc27379dad55697bf0aed7d652b35a7ae0b) Thanks [@demarchenac](https://github.com/demarchenac)! - **Breaking React API changes.** `ImageCropper` at the package root and in `@devultur/react/image-cropper` now
  share one implementation. Import `@devultur/react/styles.css` once. Replace `file` with `src` and
  `minSourceWidth` with `minWidth`. The default layout has a resizable box and a confirm button. For the previous
  fixed frame, set `mode="frame" maxZoom={3}`.

  Custom children replace the layout. Replace `ImageCropperRenderProps` with the zoom and confirm parts. Each
  confirm inherits encoding options and callbacks from the root and can override them individually. The root's
  `className` includes the controls. Use `--dvltr-crop-max-height` to limit the viewport.

  In `CropUpload`, rename `minSourceWidth` to `minWidth` and `cropperClassName` to `className`. It now accepts
  `quality` and `onError`. Both Spanish locale entries export `imageCropperLabels` and `cropUploadLabels`.

- [#98](https://github.com/devultur/devultur/pull/98) [`24d6efe`](https://github.com/devultur/devultur/commit/24d6efe21b02cb2068709a4948a42bdc2a03da59) Thanks [@demarchenac](https://github.com/demarchenac)! - **Breaking React API changes.** Import `@devultur/react/styles.css` in your global stylesheet. The transcript and
  upload zone now use the same components at the package root and in the parts entries.

  - Replace `TranscriptPanel` with `Transcript`. Pass the video player's controller as `player` to share its captions,
    credentials and time. Without a player, pass `cues`, `currentTime` and `onSeek`. Both packages export
    `fetchCaptionCues(track, access?)` for standalone WebVTT. Replace `useTranscript` with the transcript's children
    function. Its `active` field replaces `activeCueIndex`.
    The player adds its token and session header only for tracks on the video's origin. For a trusted external
    track, supply credentials directly to `fetchCaptionCues`. An explicit token replaces any previous URL token.
    Changing tracks clears the previous lines immediately, including when the next file is empty or unavailable.
    Renewing the player token or session secret retries a failed or pending same-origin transcript track. Tab moves
    directly to a line even in browsers that focus scrollable containers.
  - In `UploadZone`, rename `onUploadUrl` to `getUploadUrl`. Read `target.key` in `onComplete({ id, file, target })`
    and handle validation in `onReject` and transfer errors in `onError({ id, file, error })`. Send metadata in your
    URL request. The unused `metadata` prop is gone. File rules now match MIME types and extensions literally.
  - Custom children replace the default layout. Use the upload parts and per-item `percent` in place of
    `UploadZoneRenderProps`, its prop getters and `onProgress`. Replace `useUpload` with a zone controller or
    `uploadFileWithProgress`. Without `multiple`, a new selection replaces the current file and cancels its transfer.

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

- [#92](https://github.com/devultur/devultur/pull/92) [`24670b1`](https://github.com/devultur/devultur/commit/24670b113ae90a13c7f8580089411b90c1aff80d) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcript as parts: `@devultur/react/transcript` (`Transcript`, `TranscriptCue`) on the new `transcript` primitive.
  It lists a video's captions as lines, marks the one playing and keeps it in view inside the list, and choosing a line
  seeks the video. Linked to a player by its controller, it shows the captions the player shows (or `locale`'s) from the
  file the player loads, with the same credentials; without one it takes `cues`, `currentTime` and `onSeek`. An agent
  sees the lines and the one playing and can `seekToCue(index)`. The video player's api adds `getState`, `subscribe` and
  `cuesFor(locale)`, which is what the transcript follows.

- [#93](https://github.com/devultur/devultur/pull/93) [`ccc7f82`](https://github.com/devultur/devultur/commit/ccc7f82f56a09ed5a109f52dc781c1c0910e4869) Thanks [@demarchenac](https://github.com/demarchenac)! - An upload zone as parts: `@devultur/react/upload-zone` (`UploadZone`, `UploadZoneDropzone`, `UploadZoneTrigger`,
  `UploadZoneList`, `UploadZoneItem`, `UploadZoneItemProgress`, `UploadZoneItemCancel`, `UploadZoneItemRetry`,
  `UploadZoneItemRemove`)
  on the new `uploadZone` primitive. ui-sdk's file input takes the files (picker, drops, pastes, `accept`, size and count
  checks, announcements); the zone uploads them a few at a time with `getUploadUrl`, shows each one's progress, and
  cancels, retries with a fresh URL, or removes one. An agent sees every upload and can cancel, retry or remove it.
  `@devultur/convex/locales/es` and `es-formal` export Spanish `uploadZoneLabels` and `transcriptLabels`.

- [#94](https://github.com/devultur/devultur/pull/94) [`e7386e7`](https://github.com/devultur/devultur/commit/e7386e78e2d8a453d7f1f27cc82bc044b0261b15) Thanks [@demarchenac](https://github.com/demarchenac)! - The video player parts take volume, mute, speed and captions like any ui-sdk component's state: `volume`,
  `defaultVolume` and `onVolumeChange`; `muted`, `defaultMuted` and `onMutedChange`; `playbackRate`,
  `defaultPlaybackRate` and `onPlaybackRateChange`; and `caption` with `onCaptionChange`, next to `defaultCaption`. Each
  callback says why (`press`, `item-press`, `shortcut`, the volume slider's reasons, `imperative` or `media`) and can
  cancel, and the controller's setters take `{ reason, event }`. The seek bar seeks where a drag ends, not at every point
  on the way. The play, mute and fullscreen buttons name their keys (`aria-keyshortcuts`), and the captions no longer
  glide into place for someone who prefers reduced motion.

- [#90](https://github.com/devultur/devultur/pull/90) [`9cefeaf`](https://github.com/devultur/devultur/commit/9cefeaf7f8bfda3c0fb2ef5113f5117d2d2338d3) Thanks [@demarchenac](https://github.com/demarchenac)! - The video player parts reach the all-in-one player's features, except storyboard previews and playback metrics:
  captions (`captions`, `defaultCaption`, the `VideoPlayerCaption` overlay), quality, speed and captions menus built
  on ui-sdk menus, keyboard shortcuts on the focused player (Space/K, arrows, M, C, F), controls that hide while
  playing (`data-idle`), and a click on the video to play or pause. Left to the consumer: a big play button over the
  video, the previous caption kept under the current one, and `aspectRatio`. The parts' CSS variables take the all-in-one
  player's names (`--dvltr-text`, `--dvltr-bar-bg`, `--dvltr-track-bg`, `--dvltr-btn-size`…), so one theme fits both.
  Agents get `setCaption` and see the `caption` showing.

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
- Updated dependencies [[`7f51a28`](https://github.com/devultur/devultur/commit/7f51a2886ef2394d10a03ee16ae5abfa8d420f68), [`f41ab33`](https://github.com/devultur/devultur/commit/f41ab33a40c2bf4a9cde83c5c01d6f962a5eb042), [`fd63fcc`](https://github.com/devultur/devultur/commit/fd63fcc27379dad55697bf0aed7d652b35a7ae0b), [`24d6efe`](https://github.com/devultur/devultur/commit/24d6efe21b02cb2068709a4948a42bdc2a03da59), [`888d150`](https://github.com/devultur/devultur/commit/888d150af8bb7593782bfdf2e94e013247757dc4), [`24670b1`](https://github.com/devultur/devultur/commit/24670b113ae90a13c7f8580089411b90c1aff80d), [`ccc7f82`](https://github.com/devultur/devultur/commit/ccc7f82f56a09ed5a109f52dc781c1c0910e4869), [`e7386e7`](https://github.com/devultur/devultur/commit/e7386e78e2d8a453d7f1f27cc82bc044b0261b15), [`9cefeaf`](https://github.com/devultur/devultur/commit/9cefeaf7f8bfda3c0fb2ef5113f5117d2d2338d3), [`1ef683f`](https://github.com/devultur/devultur/commit/1ef683f479da7e9cfe8b2ed0c9bc5d0b7b7c8169), [`8ca7dca`](https://github.com/devultur/devultur/commit/8ca7dca4caf2429983d9517ca3925f05e7ea2550), [`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66)]:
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
