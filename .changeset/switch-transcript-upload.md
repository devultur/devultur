---
"@devultur/react": minor
"@devultur/primitives": minor
---

**Breaking React API changes.** Import `@devultur/react/styles.css` in your global stylesheet. The transcript and
upload zone now use the same components at the package root and in the parts entries.

- Replace `TranscriptPanel` with `Transcript`. Pass the video player's controller as `player` to share its captions,
  credentials and time. Without a player, pass `cues`, `currentTime` and `onSeek`. Both packages export
  `fetchCaptionCues(track, access?)` for standalone WebVTT. Replace `useTranscript` with the transcript's children
  function. Its `active` field replaces `activeCueIndex`.
  The player adds its token and session header only for tracks on the video's origin. For a trusted external
  track, supply credentials directly to `fetchCaptionCues`. An explicit token replaces any previous URL token.
  Changing tracks clears the previous lines immediately, including when the next file is empty or unavailable.
  Renewing the player token or session secret retries a failed or pending same-origin transcript track. Tab moves
  directly to a line even in browsers that focus scrollable containers.
- In `UploadZone`, rename `onUploadUrl` to `getUploadUrl`. Read `target.key` in `onComplete({ id, file, target })`
  and handle validation in `onReject` and transfer errors in `onError({ id, file, error })`. Send metadata in your
  URL request. The unused `metadata` prop is gone. File rules now match MIME types and extensions literally.
- Custom children replace the default layout. Use the upload parts and per-item `percent` in place of
  `UploadZoneRenderProps`, its prop getters and `onProgress`. Replace `useUpload` with a zone controller or
  `uploadFileWithProgress`. Without `multiple`, a new selection replaces the current file and cancels its transfer.
