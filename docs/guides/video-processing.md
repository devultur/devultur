# Video processing

Transcode uploaded videos to adaptive HLS and generate captions with the useVideoProcessing hook.

After a video is uploaded, trigger transcoding and captions. The `useVideoProcessing`
hook drives the full lifecycle for you.

```tsx
import { useVideoProcessing } from "@devultur/react";
import { processing } from "@/lib/processing"; // your client: see the hook's page

function VideoUploadForm({ uploadedKey }) {
  const {
    status,        // "idle" | "starting" | "transcoding" | "captioning" | "ready" | "error"
    transcodeReady,
    captionsReady,
    playlistUrl,
    thumbnailUrl,
    vttUrls,       // { "es-CO": "https://..." }
    error,
  } = useVideoProcessing(processing, uploadedKey, {
    locales: ["es-CO", "en"],
    // preset: "hero",   // optional — omit it to use the Worker's default preset
    pollInterval: 5000,     // default: 5s
  });

  if (status === "error") return <p>Error: {error}</p>;
  if (status !== "ready") return <p>Processing: {status}...</p>;

  return <p>Ready! Playlist: {playlistUrl}</p>;
}
```

The hook starts the transcode and the captions through that client, tracks progress, and cleans up on unmount.
[Its page](../react/hooks/use-video-processing.md) shows how to write the client.

For manual control, pass `autoStart: false` and call `start()` yourself.

## Choosing the outputs

Without a `preset`, the Worker uses its default preset (`config.transcode.presets` in
`createWorker`), or the adaptive HLS ladder if none is set. The ladder never upscales: only
renditions at or below the source height are encoded, up to `config.transcode.maxResolution`.
See the [self-host guide](self-host.md#rules-per-request-scope-and-hooks).

## Receiving the webhook

When you start a transcode with a `callbackUrl`, the Worker posts every event of the job to it as JSON
(`transcode.started`, `transcode.progress`, `transcode.complete`, `transcode.failed`, and `captions.complete` /
`captions.failed` for captions), with `Authorization: Bearer <WORKER_AUTH_SECRET>`. `createWebhookHandler` checks the
bearer and hands you the typed event:

```typescript
import { createWebhookHandler } from "@devultur/server";
import { media } from "./media";

export const handleMediaWebhook = createWebhookHandler(media, {
  secret: process.env.WORKER_AUTH_SECRET!,
  onTranscodeComplete: async (event) => {
    await db.videos.update(event.videoId, { playlist: event.playlistKey, duration: event.duration });
  },
  onTranscodeFailed: async (event) => {
    await db.videos.update(event.videoId, { error: event.error, retriable: event.retriable });
  },
});
```

A wrong or missing bearer gets `401` and no callback runs. Use `onEvent` to receive every event, including progress.

When the job has a webhook (`MEDIA_WEBHOOK_SECRET`, or `config.webhooks` for its scope), each callback is also signed
with that webhook's secret, with the same headers as its [media events](webhooks.md#verifying-a-webhook).
`createWebhookHandler` checks only the bearer; to verify the signature, use
`authenticateWebhook(rawBody, { headers, secret, signingSecret })` from `@devultur/core`. Once your receiver verifies
it, an auth plugin can set `webhookCredential: ""` so the callbacks carry no bearer at all.
With Convex, `@devultur/convex` serves this route once your app mounts the component with an `httpPrefix`
(`app.use(devultur, { httpPrefix: "/devultur/", ... })`), at `https://<deployment>.convex.site/devultur/webhook`.
Without `httpPrefix` Convex doesn't expose the route and every transcode times out. See
[Webhook route](../../packages/convex/README.md#webhook-route).
