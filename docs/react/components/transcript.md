# Transcript

`Transcript` displays a video's captions as selectable lines. Import the shared styles once at the top of your global CSS.

```css
@import "@devultur/react/styles.css";
```

## Follow a player

Give both components the same stable controller. The player loads the captions with its credentials and shares the cues and playback time. Selecting a line seeks the player.

```tsx
import { useState } from "react";
import { type CaptionTrack, createVideoPlayerController, Transcript, VideoPlayer } from "@devultur/react";

type LessonProps = { playlist: string; tracks: CaptionTrack[]; viewerToken?: string };

export function Lesson({ playlist, tracks, viewerToken }: LessonProps) {
  const [player] = useState(() => createVideoPlayerController());
  return (
    <>
      <VideoPlayer src={playlist} captions={tracks} token={viewerToken} controller={player} />
      <Transcript player={player} locale="es-CO" style={{ maxHeight: 320 }} />
    </>
  );
}
```

Omit `locale` to follow the selected caption track. If captions are off, the transcript uses the last selected track or the first available track. Give the panel a height limit so the active line can scroll into view. Use the arrow keys to move between lines and Enter to seek.

## Supply your own cues

Without a player, pass `cues`, `currentTime` in seconds and `onSeek`. Load WebVTT in your data loader with `await fetchCaptionCues(track)` from `@devultur/react` or `@devultur/primitives`. The helper rejects failed HTTP requests. Only supply its optional second argument, `{ token, sessionSecret }`, for a trusted track URL.

```tsx
import { Transcript, type VttCue } from "@devultur/react";

export function Lines({ cues, time, seek }: { cues: VttCue[]; time: number; seek: (seconds: number) => void }) {
  return <Transcript cues={cues} currentTime={time} onSeek={seek} style={{ height: 240 }} />;
}
```

## Migrate from TranscriptPanel

Replace `TranscriptPanel` with `Transcript`. Move `captions`, `token` and `sessionSecret` to the player and pass its controller as `player`. For custom rendering, replace `useTranscript` with a function as children. It receives `{ cues, active, locale, isLoading }`, where `active` is the former `activeCueIndex`.

The old panel forwarded credentials to the selected track regardless of origin. The linked player adds its viewer token and `X-Devultur-Session` header only when the track shares the video's origin. For a trusted external track that needs separate credentials, load it with `fetchCaptionCues(track, { token, sessionSecret })` and pass the resulting `cues` to a standalone transcript. An explicit token replaces existing `token` parameters. Changing tracks clears the old lines while the new file loads.

When the player's token or session secret changes, a linked transcript retries its failed or pending same-origin track. It keeps successfully loaded files, including an empty WebVTT file.
If you remove a track during renewal, adding it back uses the current access. Changing only its label preserves the focused line. Removing the player ends the loading state and ignores late responses.

When a focused line is replaced, the empty list holds focus while the file loads, even if another track supersedes the request. The new list restores focus at the same index or the last available line and scrolls that line into view inside the panel. If you move focus elsewhere before the lines arrive, it stays there.
This also applies when the player reconnects to a mounted transcript or the next track is already cached.
For custom lines, keep `value={index}` on each `TranscriptCue`. The index determines where focus returns even if the React key follows the cue's start time.

The root is a listbox. Style `[data-slot="transcript"]` and `[data-slot="transcript-cue"][data-active]`. See [Transcript parts](../../guides/video-player-parts.md#show-a-transcript) for custom lines and localized labels.
