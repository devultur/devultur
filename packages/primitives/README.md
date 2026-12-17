# @devultur/primitives

The media UI of Devultur without a framework: how a player reports an HLS error, parses captions and storyboards,
uploads a file with progress, bakes a cropped image and measures playback. Every framework adapter builds on it, so
a player, an upload or a cropper behaves the same in each. Today the adapter is [`@devultur/react`](../react).

You rarely install it yourself: an adapter depends on it and re-exports what apps use. Import it directly to build
your own components on the same behavior.

```bash
pnpm add @devultur/primitives
```

```ts
import { formatTime, parseVtt, uploadFileWithProgress } from "@devultur/primitives";

const cues = parseVtt(await (await fetch(captionsUrl)).text());
await uploadFileWithProgress(uploadUrl, file, { onProgress: (percent) => console.log(`${percent}%`) });
console.log(formatTime(cues.at(-1)?.end ?? 0)); // "4:05"
```

The video player is here too, as a ui-sdk primitive any framework adapter renders: `videoPlayer`, its state and
actions, `createVideoPlayerController()` to drive it from outside, and `@devultur/primitives/styles.css`, its default
look. In React, use its parts from `@devultur/react/video-player`, whose guide ships with `@devultur/react`. The
`transcript` primitive lists a video's captions as lines that follow a player through its controller and seek it
(`@devultur/react/transcript` in React).

A player of your own can take the storyboard previews and the playback metrics of Devultur's player:

```ts
import { attachPlaybackMetrics, loadStoryboard, storyboardCueAt } from "@devultur/primitives";

// Beacons for one view of a Devultur delivery URL (null for any other source). `setHls` follows hls.js while it
// plays the source; `detach` sends what's pending and stops.
const metrics = attachPlaybackMetrics(video, { src, token: () => viewerToken });
metrics?.setHls(hls);

// The frames, with the sprite sheets as blobs when a session secret is given; `release` frees them. Aborting
// `signal` stops the requests still running.
const storyboard = await loadStoryboard(storyboardUrl, { token: viewerToken, signal: controller.signal });
const frame = storyboardCueAt(storyboard.cues, hoveredSeconds); // { url, x, y, width, height }
```

## License

MIT
