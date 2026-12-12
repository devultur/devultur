---
"@devultur/primitives": minor
"@devultur/react": minor
---

The video player as a primitive and as parts. `@devultur/primitives` adds `videoPlayer` (built on ui-sdk's core: its
state mirrors the `<video>`, its actions drive it) with `createVideoPlayerController`, and `styles.css`, a default look
in the `devultur` cascade layer themed with `--dvltr-*` variables. `@devultur/react/video-player` renders it as parts
(`VideoPlayer`, `VideoPlayerVideo`, `VideoPlayerControls`, `VideoPlayerPlay`, `VideoPlayerSeek`, `VideoPlayerTime`,
`VideoPlayerMute`, `VideoPlayerVolume`, `VideoPlayerFullscreen`), seek and volume as accessible sliders.
`@devultur/react/agent` creates ui-sdk's agent bridge: an agent sees the player's state and can play, pause, seek and
change speed, quality, volume and fullscreen. The all-in-one `VideoPlayer` no longer sends the viewer token or the
session secret to URLs on another origin than the playlist's (segments or keys served elsewhere get neither).
