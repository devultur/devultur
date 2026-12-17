# @devultur/primitives

## 1.8.0

### Minor Changes

- [#87](https://github.com/devultur/devultur/pull/87) [`f41ab33`](https://github.com/devultur/devultur/commit/f41ab33a40c2bf4a9cde83c5c01d6f962a5eb042) Thanks [@demarchenac](https://github.com/demarchenac)! - New package `@devultur/primitives`: the media UI without a framework (HLS errors, captions and storyboard parsing,
  uploads with progress, cropped image baking, playback metrics, labels). `@devultur/react` now builds on it and
  re-exports the same names, so nothing changes for React apps.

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

- Updated dependencies [[`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66)]:
  - @devultur/core@1.8.0
