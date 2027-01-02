# @devultur/primitives

## 1.18.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.1

## 1.18.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.0

## 1.17.3

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.3

## 1.17.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.2

## 1.17.1

### Patch Changes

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

- Updated dependencies []:
  - @devultur/core@1.15.1

## 1.15.0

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

- Updated dependencies [[`ca5f566`](https://github.com/devultur/devultur/commit/ca5f566c31cc0357e329dcc45f62f2e9428eeba1), [`ca9e8e7`](https://github.com/devultur/devultur/commit/ca9e8e756b0d400f80c16be6b1ef963b8fc5a26f)]:
  - @devultur/core@1.14.0

## 1.13.0

### Patch Changes

- Updated dependencies [[`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0), [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51)]:
  - @devultur/core@1.13.0

## 1.12.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.12.1

## 1.12.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.12.0

## 1.11.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.11.2

## 1.11.1

### Patch Changes

- Updated dependencies [[`0818749`](https://github.com/devultur/devultur/commit/08187497d641e8e9e390ceddda3e2f623fa7912f)]:
  - @devultur/core@1.11.1

## 1.11.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.11.0

## 1.10.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.10.1

## 1.10.0

### Patch Changes

- Updated dependencies [[`f839cd2`](https://github.com/devultur/devultur/commit/f839cd2522d691e87b1c3b25513e31b7a594b2ae)]:
  - @devultur/core@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [[`e643662`](https://github.com/devultur/devultur/commit/e643662b35b0fe5064f18dd60a8967f348b03b23)]:
  - @devultur/core@1.9.0

## 1.8.1

### Patch Changes

- Updated dependencies [[`aac0438`](https://github.com/devultur/devultur/commit/aac0438c84f90f20bbb579af5824d13e2548cec2)]:
  - @devultur/core@1.8.1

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

- [#87](https://github.com/devultur/devultur/pull/87) [`f41ab33`](https://github.com/devultur/devultur/commit/f41ab33a40c2bf4a9cde83c5c01d6f962a5eb042) Thanks [@demarchenac](https://github.com/demarchenac)! - New package `@devultur/primitives`: the media UI without a framework (HLS errors, captions and storyboard parsing,
  uploads with progress, cropped image baking, playback metrics, labels). `@devultur/react` now builds on it and
  re-exports the same names, so nothing changes for React apps.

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

- Updated dependencies [[`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66)]:
  - @devultur/core@1.8.0
