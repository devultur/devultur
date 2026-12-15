# Video player parts

`@devultur/react/video-player` is the video player as parts you put together and style however you like. Its
behavior lives in `@devultur/primitives` (the `videoPlayer` primitive, built on
[ui-sdk](https://github.com/vercel-labs/ui)), so keyboard, focus and screen reader support come with it, and an
agent can drive it.

`VideoPlayer` without children is the whole player, laid out for you (see the [video player guide](video-player.md));
it's the same component that `@devultur/react` exports. Give it children and they take the place of that layout:
the parts below, in the order and with the content you want, among elements of your own. Size the root with CSS, like
`aspect-ratio: 16 / 9`.

The stylesheet lays `VideoPlayerCaption` over the video, clear of the controls, and lowers it while they're hidden. In
an element of your own, it stays in that element's flow: put `VideoPlayerControls` after it in the same element, not
each in an element of its own, and it sits on them.

## Put It Together

```tsx
import {
  VideoPlayer,
  VideoPlayerBigPlay,
  VideoPlayerCaption,
  VideoPlayerCaptionsMenu,
  VideoPlayerControls,
  VideoPlayerFullscreen,
  VideoPlayerMute,
  VideoPlayerPlay,
  VideoPlayerQualityMenu,
  VideoPlayerSeek,
  VideoPlayerSpeedMenu,
  VideoPlayerTime,
  VideoPlayerVideo,
  VideoPlayerVolume,
} from "@devultur/react/video-player";

const captions = [
  { locale: "es", label: "Español", src: "https://media.example.com/lesson-1/es.vtt" },
  { locale: "en", label: "English", src: "https://media.example.com/lesson-1/en.vtt" },
];

function Lesson({ playlist, storyboard, token }: { playlist: string; storyboard?: string; token?: string }) {
  return (
    <VideoPlayer src={playlist} token={token} storyboard={storyboard} captions={captions} defaultCaption="es">
      <VideoPlayerVideo />
      <VideoPlayerCaption />
      <VideoPlayerBigPlay />
      <VideoPlayerControls>
        <VideoPlayerSeek />
        <VideoPlayerPlay>{({ playing }) => (playing ? <PauseIcon /> : <PlayIcon />)}</VideoPlayerPlay>
        <VideoPlayerTime />
        <VideoPlayerMute />
        <VideoPlayerVolume />
        <VideoPlayerQualityMenu />
        <VideoPlayerSpeedMenu />
        <VideoPlayerCaptionsMenu />
        <VideoPlayerFullscreen />
      </VideoPlayerControls>
    </VideoPlayer>
  );
}
```

`VideoPlayer` takes the player's options: `src`, `token`, `sessionSecret`, `initialTime`, `progressInterval`,
`captions`, `defaultCaption`, `playbackRates`, `storyboard`, `metrics`, `labels`, `onError`, `onEnded` and
`onProgress`, the volume, mute, speed and captions as state of the app's own (see below), and a `controller` (see
Drive It From Outside). Each button is named for screen readers from `labels` ("Play" or "Pause", "Mute" or
"Unmute"…), so an icon is all it shows: its own, or yours as `children`, like the play button above. A menu's
button is named after the menu and its current choice ("Playback speed: 1.5x", "Captions: Off") and shows the choice
("1.5x", "Auto"), or a captions icon; for an icon of your own, give the menu part your own menu (see Style It, 4).

| Part | Element | `data-slot` | State attributes |
| --- | --- | --- | --- |
| `VideoPlayer` | `div`, a named group that takes focus; fullscreen shows it (on iPhone, the video goes fullscreen in the system player) | `video-player` | `data-playing`, `data-paused`, `data-started` (it played since its source loaded), `data-idle`, `data-muted`, `data-captions`, `data-fullscreen`, `data-error` |
| `VideoPlayerVideo` | `video`; a click plays or pauses | `video-player-video` | |
| `VideoPlayerCaption` | `div` with the cue showing, as plain text; rendered only while one is | `video-player-caption` | |
| `VideoPlayerBigPlay` | `button` over the video, rendered until the source first plays (again for each new `src`); for the pointer, so out of the tab order and hidden from screen readers, which use `VideoPlayerPlay` (keep one in the layout); a press hands the focus to the player | `video-player-big-play` | |
| `VideoPlayerControls` | `div`, a named group | `video-player-controls` | `data-idle` |
| `VideoPlayerPlay` | `button`: a play or pause icon | `video-player-play` | `data-playing` |
| `VideoPlayerMute` | `button`: a speaker icon, crossed out while silent | `video-player-mute` | `data-muted`, also at volume 0 |
| `VideoPlayerFullscreen` | `button`: an expand or shrink icon | `video-player-fullscreen` | `data-fullscreen` |
| `VideoPlayerTime` | `span`: `1:05 / 4:30` | `video-player-time` | |
| `VideoPlayerSeek` | `div` around a slider, with the buffered range (`data-name="video-player-buffered"`) and the storyboard preview; a row of its own, so put it first among the controls to have it on top | `video-player-seek` | |
| `VideoPlayerSeekPreview` | `div` with the time under the pointer, under its storyboard frame; rendered only while the pointer is on the seek bar and the `storyboard` has loaded, with a frame at that time | `video-player-seek-preview` | `data-started`, like its player's |
| `VideoPlayerVolume` | `div` around a slider | `video-player-volume` | |
| `VideoPlayerQualityMenu` | `div` around a menu of the HLS renditions and Auto; rendered with two renditions or more | `video-player-quality-menu` | |
| `VideoPlayerSpeedMenu` | `div` around a menu of the `playbackRates` (default 0.5 to 2) | `video-player-speed-menu` | |
| `VideoPlayerCaptionsMenu` | `div` around a menu of the `captions` and Off; rendered when there are any | `video-player-captions-menu` | |

Seek and volume are ui-sdk sliders: drag them, or use the arrow keys (a second on the seek bar; Page Up and Page
Down jump 10 seconds), and a screen reader announces the time as "1:05 / 4:30". While the seek bar is dragged, or an
arrow key held on it, the bar and the time show where it's going and the storyboard preview its frames, and the video
seeks there once, when it's let go; Escape during a drag puts the thumb back and seeks nothing. A screen reader's
adjustment, or an agent setting the bar, seeks at once. At volume 0 the mute button reads as muted, and unmuting brings
back the last volume the viewer heard. The menus are ui-sdk menus: arrow keys, typeahead and Escape work in them, and
their popups open over the page, fullscreen included.

### Volume, Mute, Speed and Captions

Each works like a ui-sdk component's own state: a value, a default and a change callback. `volume`, `defaultVolume`
and `onVolumeChange` (0–1); `muted`, `defaultMuted` and `onMutedChange`; `playbackRate`, `defaultPlaybackRate` and
`onPlaybackRateChange`; `caption`, `defaultCaption` and `onCaptionChange` (a track's locale, or null for none). Pass
the value or the default, not both. With the default, the player keeps the setting and tells every change, enough to
remember a viewer's volume:

```tsx
<VideoPlayer
  src={playlist}
  defaultVolume={savedVolume}
  onVolumeChange={(volume) => localStorage.setItem("volume", String(volume))}
>
  …
</VideoPlayer>
```

With the value, the player follows it, and the callback asks for another: the app decides, as with a controlled
input. The callback's second argument says why, as `reason`: `press` (the mute button), `item-press` (a menu),
`shortcut` (a key on the player), the volume slider's `drag`, `track-press`, `step-key` or `accessibility-adjust`,
`imperative` (the controller or an agent), or `media` (the media itself: the browser's own controls, a caption file
that failed, a track no longer offered). `cancel()` on it keeps the setting as it was: a change the video made on its
own goes back at once, and one a controlled value doesn't take goes back a second later. With a controlled `caption`,
turning captions on (C, or `toggleCaptions`) asks for the first track: pick another in `onCaptionChange`. A
`<VideoPlayerVideo muted />` starts the player muted, as a muted autoplay needs, unless `muted` or `defaultMuted` says
otherwise. iPhone and iPad leave the volume to the device: there the player plays at the device's and doesn't ask for
it with `onVolumeChange`.

A new `src` starts clean: its time, length, renditions, choice of one and error don't carry over from the last, and
`initialTime` applies to it. A new `token` or `sessionSecret` applies from the next request, hls.js's own retries
included, without reloading; only a source that stopped (a fatal error, like a refused token) loads again with it,
from where it was (or where a seek meanwhile moved it), playing on if it was, with the rendition back to automatic,
even when the new credentials came while the refused request was on its way. The credentials only go to the
playlist's own origin.

An error shows as `data-error` on the root, in the state's `playbackError` and through `onError`. A fatal one stays while the
source is stopped, even if what it had buffered plays on; a lesser one clears once frames play again. Nothing
announces it: for screen readers, say it in an element of your own with `role="alert"`, from `onError` or from the
root's state.

With a `storyboard` (`buildStoryboardUrl` from `@devultur/core`), the seek bar previews the frame under the
pointer. The player writes the frame and its place on the preview as CSS variables (`--dvltr-preview-image`,
`--dvltr-preview-position`, `--dvltr-preview-width`, `--dvltr-preview-height`, and `--dvltr-preview-x` along the
bar), and the stylesheet draws it. Like the captions, a storyboard on the video's own origin gets the `token` and
`sessionSecret`, and one elsewhere gets neither. With a `sessionSecret`, the sprite sheets on the storyboard's own
origin load with it and show as blobs, freed when the storyboard changes or the player goes away. A new `token` loads
the storyboard again behind the frames showing, which stay until the new ones are in.

Playback metrics (startup time, rebuffering, errors, bitrate, watch time) go to the delivery host in small batched
beacons when the source is a Devultur delivery URL: no cookies and no personal data, a random id per view. A view
lasts as long as the media does: a new token, in the URL or not, keeps it. `metrics={false}` turns them off. What a
beacon carries, and when, is in the [video player guide](video-player.md#playback-metrics).

A caption file (WebVTT) loads the first time its track is chosen, once per player and URL; a track on the source's
own origin gets the `token` as `?token=` (and the `sessionSecret`) for private media, a track elsewhere gets neither.
Changing `token` or `sessionSecret` keeps loaded files and retries a failed or pending same-origin track still
requested by the player or a linked transcript. `defaultCaption` shows as soon as its track is offered, even when the
tracks arrive after the player, and turning captions on (C, or `toggleCaptions`) picks it again, else the first
track. If a file fails to load, captions turn off, and choosing the track again tries once more.

While a video plays, the controls hide 3 seconds after the pointer last moved, and at once when a mouse leaves the
player (`data-idle` on the root and the controls); moving it, a tap, a key or focus brings them back. They stay while
a menu is open or the keyboard is in them.

### Keyboard

Once the player has focus (a click on it or Tab), these keys work anywhere inside it:

| Key | Does |
| --- | --- |
| Space, K | Play or pause |
| ← → | Back or forward 10 seconds |
| ↑ ↓ | Volume up or down 10 percentage points. Lowering the volume keeps a muted player silent. |
| M | Mute or unmute |
| C | Show or hide captions |
| F | Fullscreen |

The play, mute and fullscreen buttons name their key for screen readers (`aria-keyshortcuts`: K, M and F). A key
that belongs to the focused control stays with it: a slider's arrows, Home, End, Page Up and Page Down, every
key in a menu or a text field, and Space or Enter on a button. Every other key is the player's, so M still mutes
after a drag on the seek bar left the focus there. Keys with Ctrl, Alt or ⌘, and keys while an input method composes
text, are left to the browser.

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

With that order, import ui-sdk's own `web.css`, if you use it, without `layer(components)`: it already sits in the
`ui-sdk` layer, before the player's look, which would lose to it from `components`.

From the lightest touch to the most control:

1. **Variables.** Set any of them on `:root` or on one player:

   | Variable | Default | What it sets |
   | --- | --- | --- |
   | `--dvltr-accent` | white | Played part of the seek bar, the checked menu item's dot |
   | `--dvltr-thumb` | the accent | Slider thumbs |
   | `--dvltr-track-bg`, `--dvltr-buffered` | translucent white | The sliders' track, the buffered range |
   | `--dvltr-player-background`, `--dvltr-text` | black, white | Behind the video, text and icons |
   | `--dvltr-bar-bg` | dark gradient | Behind the controls |
   | `--dvltr-menu-bg` | dark gray | The menus' popups |
   | `--dvltr-radius` | `var(--ui-radius, 0.625rem)` | The player's corners |
   | `--dvltr-focus-ring` | white | Focus outlines |
   | `--dvltr-font`, `--dvltr-font-size` | `var(--ui-font-sans, system-ui)`, `0.875rem` | Text |
   | `--dvltr-caption-size` | `1.125rem` | Captions |
   | `--dvltr-big-play-size` | `4rem` | The big play button |
   | `--dvltr-btn-size`, `--dvltr-track-height`, `--dvltr-thumb-size`, `--dvltr-gap` | | Sizes |

   ```css
   [data-slot="video-player"] {
     --dvltr-accent: #d97706;
   }
   ```

2. **Rules.** Select a part by its `data-slot` and its state, like
   `[data-slot="video-player"][data-paused] [data-slot="video-player-controls"]`. Inside seek and volume, the
   slider's own parts are `slider-control`, `slider-track`, `slider-indicator` and `slider-thumb`. A menu's button
   is its `menu-trigger`, and its popup is `[data-name="video-player-menu"]`, with `menu-radio-item` and
   `menu-item-indicator` inside. `data-idle` stays on while a menu is open or the keyboard is in the controls (the
   stylesheet keeps them visible then), so a rule of your own on it needs the same guard:
   `[data-slot="video-player"][data-idle]:not(:has(:focus-visible, :popover-open))`. The player writes how far the
   controls reach up from its bottom edge, without their top padding, as `--dvltr-controls-reach` on the root: the big
   play button and the caption keep above it, however many rows the controls wrap to. With more than one
   `VideoPlayerControls`, the lowest one counts, with the groups you stack it with in an element of yours, like a
   seek row over a row of buttons. A group laid out on its own, as the player's child, doesn't: a title bar, a
   cluster over the middle or a rail down the side. So put groups you stack in one element, rather than placing each
   with a margin or an offset. They're measured from the layout, without their own transforms.
3. **Props.** `className` and `style` take a value or a function of the part's state, and `render` swaps the element
   for one of yours, keeping the part's attributes and handlers:

   ```tsx
   <VideoPlayer src={playlist} className={({ playing }) => (playing ? "player is-playing" : "player")}>
     <VideoPlayerPlay render={<MyIconButton />} />
   </VideoPlayer>
   ```

4. **Your own slider, menu or content.** Give `VideoPlayerSeek`, `VideoPlayerSeekPreview`, `VideoPlayerVolume`,
   `VideoPlayerTime`, `VideoPlayerCaption` or a menu a function as `children` and it replaces what they render, with
   their state (`currentTime`, `scrub`, `duration`, `buffered`, `frame`, `text`, `rates`, `captions`…). Seek content
   of your own leaves the storyboard preview out: render `<VideoPlayerSeekPreview />` in it, which the stylesheet
   places over the seek bar. It seeks with the controller's `seek`, on every move unless it keeps the drag itself:
   `scrub` is the default seek bar's. Call the controller (below) from it, like a speed menu with an icon of your own:

   ```tsx
   import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";

   <VideoPlayerSpeedMenu>
     {({ rates, labels }) => (
       <Menu>
         <MenuTrigger aria-label={labels.speed}>
           <GaugeIcon />
         </MenuTrigger>
         {/* The stylesheet's menu look goes by this name. */}
         <MenuContent side="top" data-name="video-player-menu">
           {rates.map((rate) => (
             <MenuItem key={rate} value={String(rate)} onSelect={() => player.setPlaybackRate(rate)}>
               {`${rate}x`}
             </MenuItem>
           ))}
         </MenuContent>
       </Menu>
     )}
   </VideoPlayerSpeedMenu>
   ```

Or leave the stylesheet out and style every part from scratch.

## Drive It From Outside

A controller plays, pauses or seeks the player from anywhere, like a chapter list next to it:

```tsx
import { useState } from "react";
import { createVideoPlayerController, VideoPlayer } from "@devultur/react/video-player";

export function Demo({ playlist }: { playlist: string }) {
  const [player] = useState(() => createVideoPlayerController());
  return (
    <>
      <button type="button" onClick={() => player.seek(95)}>Jump to the demo</button>
      <VideoPlayer src={playlist} controller={player} />
    </>
  );
}
```

It has the player's actions: `play`, `pause`, `togglePlay`, `seek(seconds)`, `setVolume(0–1)`, `setMuted`,
`toggleMuted`, `setPlaybackRate`, `setQuality(index, or -1 for automatic)`, `setCaption(locale, or null to hide them)`,
`toggleCaptions`, `setFullscreen` and `toggleFullscreen`. It takes the place of `VideoPlayerRef`, the earlier player's
`ref`: the same actions, with `toggleMute` as `toggleMuted` and `state` as `getState()`. The ones that change a setting
take `{ reason, event }` as their last argument, for its `on<Key>Change` (`imperative` otherwise), and a controlled
setting still decides. Its state is `getState()`, undefined until the player is on the page and once it leaves;
`subscribe(listener)` calls back on every change, and as the player comes and goes. `cuesFor(locale)` resolves with a
track's cues from the file its captions load (it rejects for a locale the player has no captions in, and is undefined
with no player). The parts hand their state to a function as `children` or `className`.

`setVolume` takes a number from 0 to 1 inclusive. For half volume, call `player.setVolume(0.5)`.
An out-of-range value throws without changing the volume or mute state.
Setting a positive volume requests an unmute once that volume takes effect. If you control `volume`, the player
waits up to one second for that value. Canceling the change or keeping the old volume leaves the video muted.
If React hides the player in an `Activity` during the callback, the same player and source can resume the
request within one second of the original action. That second includes time spent in the callback. This also
applies when unmuting at zero restores the last audible volume. A new sound request, source or player cancels it.

## Show a Transcript

`@devultur/react/transcript` lists a video's captions as lines next to the player: the line playing is marked and
kept in view, and choosing one seeks the video to it. Give it the player's controller, and it follows that player
wherever each sits on the page:

```tsx
import { useState } from "react";
import type { CaptionTrack } from "@devultur/react";
import { Transcript } from "@devultur/react/transcript";
import { createVideoPlayerController, VideoPlayer } from "@devultur/react/video-player";

type LessonProps = { playlist: string; captions: CaptionTrack[] };

export function Lesson({ playlist, captions }: LessonProps) {
  const [player] = useState(() => createVideoPlayerController());
  return (
    <div className="lesson">
      <VideoPlayer src={playlist} captions={captions} defaultCaption="es" controller={player} />
      <Transcript player={player} className="h-96" />
    </div>
  );
}
```

It shows the captions the player shows, else the ones it showed last, else its first track; `locale` picks one. It
reads them from the file the player loads for its captions, with the same credentials and once per URL, so a
transcript costs no second request for the captions on screen. Without a player, give it `cues` (`{ start, end, text
}`, in seconds), `currentTime` and `onSeek(seconds)`, and it follows those instead.

Give it a height (`h-96`, `max-height`, a grid row): it scrolls its own lines and never the page, and after the
viewer scrolls, drags its scrollbar, uses the arrow keys or focuses a line, it leaves the view alone for 3 seconds
(`FOLLOW_PAUSE_MS`). The transcript is a listbox: each line is a `TranscriptCue`, an option, and the line playing is
the selected one (`aria-selected`, `data-active`). It's one Tab stop, landing on the line playing; Up, Down, Home
and End move between lines, and Enter or a click seeks. When shorter lines replace the focused one, focus moves to
the last line left. The default look uses the page's text color and takes
`--dvltr-transcript-active` for the marked line's background. A function as `children` replaces the lines, and one
on `TranscriptCue` replaces a line's content:

```tsx
<Transcript player={player} labels={{ transcript: "Transcripción" }}>
  {({ cues }) =>
    cues.map((_cue, index) => (
      <TranscriptCue key={index} value={index}>
        {({ time, text, isActive }) => (
          <>
            <span className="tabular-nums">{time}</span> {isActive ? <strong>{text}</strong> : text}
          </>
        )}
      </TranscriptCue>
    ))
  }
</Transcript>
```

An agent sees the line playing (`active`) and the lines as the transcript's items, by index and as `0:04 text`:
listed when there are 10 or fewer, counted otherwise. `seekToCue` takes an index or a line's label (`0:04 text`) and
seeks there; `createTranscriptController()` does the same from your code with an index.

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
  "actions": [
    "play",
    "pause",
    "seek",
    "setVolume",
    "setMuted",
    "setPlaybackRate",
    "setQuality",
    "setCaption",
    "setFullscreen"
  ],
  "label": "Video player",
  "playing": false,
  "currentTime": 0,
  "duration": 270,
  "volume": 1,
  "muted": false,
  "playbackRate": 1,
  "quality": -1,
  "caption": null,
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
`No speed 3. Speeds: 0.5, 0.75, 1, 1.25, 1.5, 2.` or
`No captions "fr". Captions: es (Español), en (English); null hides them.`

The `label` is the player's `labels.player` ("Video player" by default); with more than one player on a page, give
each its own. ui-sdk's agent docs cover the rest: approving actions with `allow`, and registering the tools with the
browser through WebMCP (`node_modules/@ui-sdk/react/docs/agents.md`).
