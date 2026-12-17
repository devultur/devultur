---
"@devultur/primitives": minor
"@devultur/react": minor
---

A transcript as parts: `@devultur/react/transcript` (`Transcript`, `TranscriptCue`) on the new `transcript` primitive.
It lists a video's captions as lines, marks the one playing and keeps it in view inside the list, and choosing a line
seeks the video. Linked to a player by its controller, it shows the captions the player shows (or `locale`'s) from the
file the player loads, with the same credentials; without one it takes `cues`, `currentTime` and `onSeek`. An agent
sees the lines and the one playing and can `seekToCue(index)`. The video player's api adds `getState`, `subscribe` and
`cuesFor(locale)`, which is what the transcript follows. The all-in-one `TranscriptPanel` is unchanged.
