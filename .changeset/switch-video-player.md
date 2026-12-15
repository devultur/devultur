---
"@devultur/react": minor
"@devultur/convex": minor
"@devultur/primitives": minor
---

`VideoPlayer` from `@devultur/react` is now the player built from parts: the same component as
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

| Removed | Use |
| --- | --- |
| `aspectRatio` | `style={{ aspectRatio: "16 / 9" }}` or CSS on the root |
| `children` as a function of `VideoPlayerRenderProps` | the parts, or `children` as a function of `VideoPlayerState` |
| `ref: VideoPlayerRef` | `controller={createVideoPlayerController()}`, with `toggleMute` as `toggleMuted` and `state` as `getState()`; `setPlaybackRate`, `setQuality` and `setCaption` throw for a speed, quality or locale the player doesn't offer; `ref` is the root `<div>` |
| `useVideoPlayer` | the parts and a controller |
| `useStoryboard` | `loadStoryboard` |
| `DefaultControls` | `VideoPlayer` without children, or `VideoPlayerControls` around the parts you pick |
| `PlayButton`, `FullscreenButton`, `TimeDisplay` | `VideoPlayerPlay`, `VideoPlayerFullscreen`, `VideoPlayerTime` |
| `SeekBar`, `StoryboardPreview` | `VideoPlayerSeek`, `VideoPlayerSeekPreview` |
| `VolumeControl` | `VideoPlayerMute` and `VideoPlayerVolume` |
| `QualityButton`, `SpeedButton`, `CaptionButton`, `CaptionSelector` | `VideoPlayerQualityMenu`, `VideoPlayerSpeedMenu`, `VideoPlayerCaptionsMenu` |
| `CaptionOverlay` | `VideoPlayerCaption` |
| `VideoPlayerRenderProps`, `CaptionSelectorProps` | `VideoPlayerState` |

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
