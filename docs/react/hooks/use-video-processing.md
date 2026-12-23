# useVideoProcessing

Drive the full transcode + captions lifecycle for an uploaded video from one hook.

`useVideoProcessing` triggers transcoding and captions for an uploaded key, polls
for status, and exposes the resulting playlist, thumbnail, and caption URLs. It
cleans up on unmount.

## Import

```tsx
import { useVideoProcessing } from "@devultur/react";
```

## Usage

Starting a job needs a server credential, so the hook talks to your backend through a small client of yours. Your
endpoints call `media.transcode()`, `media.getTranscodeStatus()`, `media.requestCaptions()` and
`media.getCaptionsStatus()` of `@devultur/core`.

```tsx
import { buildMediaUrl } from "@devultur/core";
import type { MediaRouterLike } from "@devultur/react";

const processing: MediaRouterLike = {
  transcode: (key, options) => post("/api/transcode", { key, ...options }),
  getTranscodeStatus: (jobId) => get(`/api/transcode/${jobId}`),
  requestCaptions: (key, locales) => post("/api/captions", { key, locales }),
  getCaptionsStatus: (transcriptId) => get(`/api/captions/${transcriptId}`),
  getMediaUrl: (key) => buildMediaUrl("https://media.example.com", key, { token: viewerToken }),
};

function VideoUploadForm({ uploadedKey }) {
  const { status, playlistUrl, vttUrls, error } = useVideoProcessing(processing, uploadedKey, {
    locales: ["es-CO", "en"],
  });

  if (status === "error") return <p>Error: {error}</p>;
  if (status !== "ready") return <p>Processing: {status}…</p>;
  return <p>Ready! Playlist: {playlistUrl}</p>;
}
```

The client can live inside the component, where your viewer token is: the hook uses the latest one it got. If an effect of
yours depends on `vttUrls`, create the client with `useMemo`, because a new client gives a new object.

## Parameters

| Parameter | Type | Description |
| --- | --- | --- |
| `media` | `MediaRouterLike` | Your client: it starts the jobs, reads their status and turns a key into a URL. |
| `key` | `string` | The uploaded object key to process. |
| `options` | `UseVideoProcessingOptions` | See below. |

### Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `locales` | `string[]` | `[]` | Caption locales to request (transcription + translations). |
| `preset` | `string` | — | A preset of the Worker. Omitted: its default preset, or the usual HLS ladder. |
| `pollInterval` | `number` | `5000` | Status poll interval in ms. |
| `autoStart` | `boolean` | `true` | Start automatically on mount. Set `false` and call `start()` yourself for manual control. |

## Returns

| Field | Type | Description |
| --- | --- | --- |
| `status` | `"idle" \| "starting" \| "transcoding" \| "captioning" \| "ready" \| "error"` | Current lifecycle stage. |
| `transcodeReady` | `boolean` | Transcoding has finished. |
| `captionsReady` | `boolean` | Captions have finished. |
| `playlistUrl` | `string \| null` | HLS playlist URL once ready. |
| `thumbnailUrl` | `string \| null` | Generated thumbnail URL. |
| `vttUrls` | `Record<string, string>` | VTT URL per locale, e.g. `{ "es-CO": "…" }`. |
| `transcriptId` | `string \| null` | Id of the captions job, once requested. |
| `error` | `string \| null` | Error message when `status` is `"error"`. |
| `start` | `() => void` | Manually start processing (with `autoStart: false`). |

## See also

- [Video processing guide](../../guides/video-processing.md)
