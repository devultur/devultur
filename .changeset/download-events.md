---
"@devultur/core": minor
"@devultur/self-host": minor
"@devultur/convex": minor
---

Know what happened to a download link. `createDownloadLink` takes `metadata` (who the link is for), and a webhook that lists them gets `download.started`, `download.finished` (with `isComplete` and `bytesSent`) and `download.rejected`. In Convex, `registerDevulturWebhook` runs your `onDownload` mutation once per event; the component's own route acknowledges them.

TypeScript: `WebhookEvent` has three more types. Code that finds the last type by elimination (`if (event.type === "media.deleted") … else …`) has to name it.

Update `@devultur/convex` before you list these events for a webhook that points at the component's route: earlier versions answer `400` to them. In general, update it before the Worker: `onDownload` refuses a `reason` it doesn't know.
