# VideoPlayer

Adaptive HLS player with captions, quality and speed menus, storyboard previews and keyboard shortcuts.

> [!IMPORTANT]
> Playback metrics are on by default: anonymous, with no cookies, sent to the media host that serves the video.
> `metrics={false}` turns them off. [What is sent and where](../../guides/video-player.md#playback-metrics).

Without children, `VideoPlayer` is the whole player: the video, its captions, a big play button until it first plays,
and the controls (seek bar, play, time, mute, volume, the quality, speed and captions menus, fullscreen). Children take
the place of that layout: see the [video player parts guide](../../guides/video-player-parts.md).

## Import

```tsx
import { VideoPlayer } from "@devultur/react";
```

Its look comes from the package's stylesheet, imported once in your global CSS:

```css
@import "@devultur/react/styles.css";
```

## Usage

```tsx
<VideoPlayer
  src={video.playlistUrl}
  token={viewerToken}
  captions={[
    { locale: "es-CO", label: "Español", src: video.captions.esCO },
    { locale: "en", label: "English", src: video.captions.en },
  ]}
  defaultCaption="es-CO"
  initialTime={progress.lastPosition}
  onProgress={(time) => saveProgress(video.id, time)}
  onEnded={() => markComplete(video.id)}
  style={{ aspectRatio: "16 / 9" }}
/>
```

## Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `src` | `string` | — | HLS playlist (`.m3u8`), or a file the browser plays itself. |
| `token` | `string` | — | Viewer token: a bearer on HLS requests, `?token=` on caption files, both only on the video's own origin. A new one applies without reloading the video; a token inside `src` makes a new source, which loads anew. |
| `sessionSecret` | `string` | — | Sent with the token when the token is session-bound. |
| `captions` | `CaptionTrack[]` | — | Caption tracks for the captions menu. Their WebVTT files load when chosen. |
| `defaultCaption` | `string` | — | Locale whose captions show from the start, as soon as its track is offered; C turns captions back on to it. |
| `caption`, `onCaptionChange` | `string \| null` | — | The captions showing, as state of your own. |
| `initialTime` | `number` | — | Where playback starts, in seconds, once the metadata loads: once per source. |
| `playbackRates` | `number[]` | `[0.5, 0.75, 1, 1.25, 1.5, 2]` | Speeds offered in the speed menu. |
| `volume`, `defaultVolume`, `onVolumeChange` | `number` (0–1) | `1` | The volume, controlled or from the start. |
| `muted`, `defaultMuted`, `onMutedChange` | `boolean` | `false` | Muted, controlled or from the start (a muted autoplay needs `defaultMuted`). |
| `playbackRate`, `defaultPlaybackRate`, `onPlaybackRateChange` | `number` | `1` | The speed, controlled or from the start. |
| `storyboard` | `string` | — | Storyboard WebVTT URL (`buildStoryboardUrl` from `@devultur/core`): the seek bar previews the frame under the pointer. |
| `progressInterval` | `number` | — | Minimum ms between `onProgress` calls. Omit to call it on every tick. |
| `onProgress` | `(currentTime: number, percent: number) => void` | — | Called as playback advances. |
| `onEnded` | `() => void` | — | Called when playback reaches the end. |
| `onError` | `(error: VideoPlayerError) => void` | — | Called when the playlist or a segment can't load: on a `401` (even when hls.js would keep trying) and on any error hls.js can't recover from. `VideoPlayerError` has the HTTP `status`, the response body's `code` (e.g. `session_mismatch`), `fatal` and hls.js's `details`. |
| `metrics` | `boolean` | `true` | Anonymous playback quality beacons (startup, rebuffering, errors, bitrate, watch time), with no cookies, to `POST /v1/metrics/playback` on the video's own host, for Devultur delivery URLs only. The self-host Worker accepts and discards them. `false` turns them off. See [Playback metrics](../../guides/video-player.md#playback-metrics). |
| `labels` | `Partial<VideoPlayerLabels>` | English | The strings the player shows or announces (accessible names, menu items). Pass any subset; `defaultVideoPlayerLabels` has the rest. Spanish: `videoPlayerLabels` from `@devultur/convex/locales/es` or `locales/es-formal`. |
| `controller` | `VideoPlayerController` | — | Drives the player from outside: `createVideoPlayerController()`. |
| `className`, `style` | a value, or a function of `VideoPlayerState` | — | On the root `<div>`. Size it here, like `aspect-ratio: 16 / 9`. |
| `children` | `ReactNode`, or a function of `VideoPlayerState` | the player's own layout | Your own layout of the parts. |

The root takes the rest of a `<div>`'s props too; `ref` is the root `<div>`.

## Keyboard shortcuts

Once the player has focus:

| Key | Action |
| --- | --- |
| `Space`, `K` | Play / pause |
| `←` `→` | Seek ∓10s |
| `↑` `↓` | Volume ∓10% |
| `F` | Fullscreen |
| `C` | Toggle captions |
| `M` | Mute |

The seek bar and the volume slider keep their own arrow keys (a second on the seek bar; Page Up and Page Down jump 10
seconds), and the menus theirs.

## Labels

```tsx
import { VideoPlayer } from "@devultur/react";
import { videoPlayerLabels } from "@devultur/convex/locales/es";

<VideoPlayer src={video.playlistUrl} labels={videoPlayerLabels} />;
```

The parts of a layout of your own take the root's `labels`.

## Drive it from outside

```tsx
import { useState } from "react";
import { createVideoPlayerController, VideoPlayer } from "@devultur/react";

export function VideoWithChapter({ playlist }: { playlist: string }) {
  const [player] = useState(() => createVideoPlayerController());
  return (
    <>
      <button type="button" onClick={() => player.seek(30)}>Jump to 0:30</button>
      <VideoPlayer src={playlist} controller={player} />
    </>
  );
}
```

The controller has `play`, `pause`, `togglePlay`, `seek`, `setVolume`, `setMuted`, `toggleMuted`, `setPlaybackRate`,
`setQuality`, `setCaption`, `toggleCaptions`, `setFullscreen`, `toggleFullscreen`, `getState()`, `subscribe` and
`cuesFor`. See [Drive It From Outside](../../guides/video-player-parts.md#drive-it-from-outside).

## See also

- [Video player guide](../../guides/video-player.md)
- [Video player parts](../../guides/video-player-parts.md): your own layout, styling, transcripts and agents.
