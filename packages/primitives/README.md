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
look. In React, use its parts from `@devultur/react/video-player`, whose guide ships with `@devultur/react`.

## License

MIT
