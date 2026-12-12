---
"@devultur/primitives": minor
"@devultur/react": minor
---

The video player parts reach the all-in-one player's features, except storyboard previews and playback metrics:
captions (`captions`, `defaultCaption`, the `VideoPlayerCaption` overlay), quality, speed and captions menus built
on ui-sdk menus, keyboard shortcuts on the focused player (Space/K, arrows, M, C, F), controls that hide while
playing (`data-idle`), and a click on the video to play or pause. Left to the consumer: a big play button over the
video, the previous caption kept under the current one, and `aspectRatio`. The parts' CSS variables take the all-in-one
player's names (`--dvltr-text`, `--dvltr-bar-bg`, `--dvltr-track-bg`, `--dvltr-btn-size`…), so one theme fits both.
Agents get `setCaptions` and see the `caption` showing.
