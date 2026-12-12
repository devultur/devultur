---
"@devultur/primitives": minor
"@devultur/react": minor
---

The video player parts take volume, mute, speed and captions like any ui-sdk component's state: `volume`,
`defaultVolume` and `onVolumeChange`; `muted`, `defaultMuted` and `onMutedChange`; `playbackRate`,
`defaultPlaybackRate` and `onPlaybackRateChange`; and `caption` with `onCaptionChange`, next to `defaultCaption`. Each
callback says why (`press`, `item-press`, `shortcut`, the volume slider's reasons, `imperative` or `media`) and can
cancel, and the controller's setters take `{ reason, event }`. The seek bar seeks where a drag ends, not at every point
on the way. The play, mute and fullscreen buttons name their keys (`aria-keyshortcuts`), and the captions no longer
glide into place for someone who prefers reduced motion.
