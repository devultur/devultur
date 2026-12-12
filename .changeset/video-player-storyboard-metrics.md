---
"@devultur/primitives": minor
"@devultur/react": minor
---

The video player parts take `storyboard` and `metrics`, like the all-in-one player. With a storyboard, the seek bar
previews the frame under the pointer (`VideoPlayerSeekPreview`, inside `VideoPlayerSeek`); the primitive writes the
frame as `--dvltr-preview-*` CSS variables, so any adapter's markup gets it. Playback metrics are on for Devultur
delivery URLs, from the element and hls.js alike, and `metrics: false` turns them off. `@devultur/primitives` also
exports `loadStoryboard` and `attachPlaybackMetrics` for players of your own. The all-in-one player's
`useStoryboard` now loads through `loadStoryboard`: it stops its requests when the storyboard changes or the player
goes, and the session secret only goes to sprite sheets on the storyboard's own origin.
