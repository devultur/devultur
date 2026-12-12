# Video player parts

`@devultur/react/video-player` is the video player as parts you put together and style however you like. Its
behavior lives in `@devultur/primitives` (the `videoPlayer` primitive, built on
[ui-sdk](https://github.com/vercel-labs/ui)), so keyboard, focus and screen reader support come with it, and an
agent can drive it.

Not in the parts yet: captions, the quality and speed menus, storyboard previews and playback metrics. The
all-in-one `VideoPlayer` from `@devultur/react` keeps all of them meanwhile (see the
[video player guide](video-player.md)). Both exist side by side: import the parts from the `/video-player` entry.

## Put It Together

```tsx
import {
  VideoPlayer,
  VideoPlayerControls,
  VideoPlayerFullscreen,
  VideoPlayerMute,
  VideoPlayerPlay,
  VideoPlayerSeek,
  VideoPlayerTime,
  VideoPlayerVideo,
  VideoPlayerVolume,
} from "@devultur/react/video-player";

function Lesson({ playlist, token }: { playlist: string; token?: string }) {
  return (
    <VideoPlayer src={playlist} token={token}>
      <VideoPlayerVideo />
      <VideoPlayerControls>
        <VideoPlayerSeek />
        <VideoPlayerPlay>{({ playing }) => (playing ? <PauseIcon /> : <PlayIcon />)}</VideoPlayerPlay>
        <VideoPlayerTime />
        <VideoPlayerMute>{({ muted }) => (muted ? <MutedIcon /> : <VolumeIcon />)}</VideoPlayerMute>
        <VideoPlayerVolume />
        <VideoPlayerFullscreen>{({ fullscreen }) => (fullscreen ? <ShrinkIcon /> : <ExpandIcon />)}</VideoPlayerFullscreen>
      </VideoPlayerControls>
    </VideoPlayer>
  );
}
```

`VideoPlayer` takes the player's options: `src`, `token`, `sessionSecret`, `initialTime`, `progressInterval`,
`labels`, `controller`, `onError`, `onEnded` and `onProgress`, as in the all-in-one player. Each button is named for
screen readers from `labels` ("Play" or "Pause", "Mute" or "Unmute"…), so its content can be an icon alone.

| Part | Element | `data-slot` | State attributes |
| --- | --- | --- | --- |
| `VideoPlayer` | `div`, a named group; fullscreen shows it (on iPhone, the video goes fullscreen in the system player) | `video-player` | `data-playing`, `data-paused`, `data-muted`, `data-fullscreen`, `data-error` |
| `VideoPlayerVideo` | `video` | `video-player-video` | |
| `VideoPlayerControls` | `div`, a named group | `video-player-controls` | |
| `VideoPlayerPlay` | `button` | `video-player-play` | `data-playing` |
| `VideoPlayerMute` | `button` | `video-player-mute` | `data-muted`, also at volume 0 |
| `VideoPlayerFullscreen` | `button` | `video-player-fullscreen` | `data-fullscreen` |
| `VideoPlayerTime` | `span`: `1:05 / 4:30` | `video-player-time` | |
| `VideoPlayerSeek` | `div` around a slider, with the buffered range (`data-name="video-player-buffered"`); a row of its own, so put it first among the controls to have it on top | `video-player-seek` | |
| `VideoPlayerVolume` | `div` around a slider | `video-player-volume` | |

Seek and volume are ui-sdk sliders: drag them, or use the arrow keys (a second on the seek bar; Page Up and Page
Down jump 10 seconds), and a screen reader announces the time as "1:05 / 4:30". At volume 0 the mute button reads as
muted, and unmuting brings back the last volume the viewer heard.

A new `src` starts clean: its time, length, renditions, choice of one and error don't carry over from the last, and
`initialTime` applies to it. A new `token` or `sessionSecret` applies from the next request, hls.js's own retries
included, without reloading; only a source that stopped (a fatal error, like a refused token) loads again with it,
from where it was (or where a seek meanwhile moved it), playing on if it was, with the rendition back to automatic,
even when the new credentials came while the refused request was on its way. The credentials only go to the
playlist's own origin.

An error shows as `data-error` on the root, in the state's `error` and through `onError`. A fatal one stays while the
source is stopped, even if what it had buffered plays on; a lesser one clears once frames play again. Nothing
announces it: for screen readers, say it in an element of your own with `role="alert"`, from `onError` or from the
root's state.

## Style It

Import the default look once, at the top of your global stylesheet:

```css
@import "@devultur/react/styles.css";
```

It sits in a cascade layer named `devultur`, after ui-sdk's, so any style of yours that isn't in a layer wins, with
no specificity to fight. With Tailwind CSS v4, name the layers' order first, so its reset (`base`) comes before the
player's look and its utilities after:

```css
@layer theme, base, ui-sdk, devultur, components, utilities;
@import "tailwindcss";
@import "@devultur/react/styles.css";
```

From the lightest touch to the most control:

1. **Variables.** Set any of them on `:root` or on one player:

   | Variable | Default | What it sets |
   | --- | --- | --- |
   | `--dvltr-accent` | white | Played part of the seek bar, slider thumbs |
   | `--dvltr-track`, `--dvltr-buffered` | translucent white | The sliders' track, the buffered range |
   | `--dvltr-player-background`, `--dvltr-player-foreground` | black, white | Behind the video, text and icons |
   | `--dvltr-player-scrim` | dark gradient | Behind the controls |
   | `--dvltr-radius` | `var(--ui-radius, 0.625rem)` | The player's corners |
   | `--dvltr-focus-ring` | white | Focus outlines |
   | `--dvltr-font` | `var(--ui-font-sans, system-ui)` | Text |
   | `--dvltr-control-size`, `--dvltr-track-height`, `--dvltr-thumb-size`, `--dvltr-gap` | | Sizes |

   ```css
   [data-slot="video-player"] {
     --dvltr-accent: #d97706;
     --dvltr-radius: 0;
   }
   ```

2. **Rules.** Select a part by its `data-slot` and its state, like
   `[data-slot="video-player"][data-paused] [data-slot="video-player-controls"]`. Inside seek and volume, the
   slider's own parts are `slider-control`, `slider-track`, `slider-indicator` and `slider-thumb`.
3. **Props.** `className` and `style` take a value or a function of the part's state, and `render` swaps the element
   for one of yours, keeping the part's attributes and handlers:

   ```tsx
   <VideoPlayer src={playlist} className={({ playing }) => (playing ? "player is-playing" : "player")}>
     <VideoPlayerPlay render={<MyIconButton />} />
   </VideoPlayer>
   ```

4. **Your own slider or content.** Give `VideoPlayerSeek`, `VideoPlayerVolume` or `VideoPlayerTime` a function as
   `children` and it replaces what they render, with their state (`currentTime`, `duration`, `buffered`…).

Or leave the stylesheet out and style every part from scratch.

## Drive It From Outside

A controller plays, pauses or seeks the player from anywhere, like a chapter list next to it:

```tsx
import { createVideoPlayerController, VideoPlayer } from "@devultur/react/video-player";

const [player] = useState(() => createVideoPlayerController());

<button type="button" onClick={() => player.seek(95)}>Jump to the demo</button>
<VideoPlayer src={playlist} controller={player}>…</VideoPlayer>
```

It has the player's actions: `play`, `pause`, `togglePlay`, `seek(seconds)`, `setVolume(0–1)`, `setMuted`,
`toggleMuted`, `setPlaybackRate`, `setQuality(index, or -1 for automatic)`, `setFullscreen` and `toggleFullscreen`.

## Let an Agent Use It

The player joins ui-sdk's agent bridge. Create the bridge once, before the page renders:

```ts
import { createAgent } from "@devultur/react/agent";

export const agent = createAgent();
```

`agent.snapshot()` lists the player with its state and the actions it takes:

```json
{
  "ref": "c1",
  "component": "video-player",
  "actions": ["play", "pause", "seek", "setVolume", "setMuted", "setPlaybackRate", "setQuality", "setFullscreen"],
  "label": "Video player",
  "playing": false,
  "currentTime": 0,
  "duration": 270,
  "volume": 1,
  "muted": false,
  "playbackRate": 1,
  "quality": -1,
  "fullscreen": false
}
```

`agent.act()` runs them through the player, in order:

```ts
await agent.act({
  steps: [
    { ref: "Video player", action: "seek", args: [95] },
    { ref: "Video player", action: "setPlaybackRate", args: [1.5] },
    { ref: "Video player", action: "play", args: [] },
  ],
});
```

A step that asks for something the player doesn't offer fails with what it does, so the agent can correct itself:
`No speed 3. Speeds: 0.5, 0.75, 1, 1.25, 1.5, 2.` The `label` is the player's `labels.player` ("Video player" by
default); with more than one player on a page, give each its own. ui-sdk's agent docs cover the rest: approving
actions with `allow`, and registering the tools with the browser through WebMCP
(`node_modules/@ui-sdk/react/docs/agents.md`).
