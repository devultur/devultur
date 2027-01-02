# @devultur/core

## 1.18.1

## 1.18.0

## 1.17.3

## 1.17.2

## 1.17.1

## 1.17.0

### Minor Changes

- [#150](https://github.com/devultur/devultur/pull/150) [`0f71a56`](https://github.com/devultur/devultur/commit/0f71a56c39031eb7954fa1274b8df420c5bba630) Thanks [@demarchenac](https://github.com/demarchenac)! - Color a drawing by pieces with `@devultur/core/line-art`. `readLineArt` turns a photo of a page to color into clean lines and the areas they enclose, in the browser and without a service. `paintLineArt` paints them, `suggestColors` picks inks for the whole page around the ones that a person locked, and `numberPieces` with `readGroups` let a vision model of your choice group the pieces into things.

## 1.16.0

## 1.15.1

## 1.15.0

### Minor Changes

- [#146](https://github.com/devultur/devultur/pull/146) [`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59) Thanks [@demarchenac](https://github.com/demarchenac)! - Viewer tokens for one media. `issueToken(userId, { key })` and `POST /v1/token` with a `key` give a token that opens only that media: a video with its playlist, segments, HLS key, poster, storyboard and captions, an image with its transforms, or one `asset/` file. A public media needs no token, so its key gets `400 invalid_key`. In Convex, the exposed `issueViewerToken` takes `key` too, so your guard decides on that file and `tokenArgs={{ key }}` works; the component's own also takes `expiresIn`, for your server only.

  Update the Worker first: one from before this version ignores `key`, and `issueToken` then throws `token_key_unsupported` instead of returning a token that opens everything.

  Plugins: `issueCredential` gets the media in `path` for a viewer token too. A `res` claim still limits the token, whatever `key` the request asks for, and it can name one exact path by ending in `$`. A plugin that reads `res` itself uses the new `resourceCovers`, the rule the delivery gate follows.

## 1.14.1

### Patch Changes

- [#144](https://github.com/devultur/devultur/pull/144) [`b1600a4`](https://github.com/devultur/devultur/commit/b1600a4ba6e6d2c4a336fa98129cfc0f54093ca2) Thanks [@demarchenac](https://github.com/demarchenac)! - `reconstructPdfTable` no longer splits amounts like `559 687,79` in a table in Courier when there's an account or a phone in a wide bold font above it.

## 1.14.0

### Minor Changes

- [#140](https://github.com/devultur/devultur/pull/140) [`ca5f566`](https://github.com/devultur/devultur/commit/ca5f566c31cc0357e329dcc45f62f2e9428eeba1) Thanks [@demarchenac](https://github.com/demarchenac)! - A transcode event that comes late can't undo a newer one in three more cases.

  - The Worker no longer passes on the crash notice of a run that had already completed, or of one launched before it.
  - The Convex component ignores transcode and captions events from before the record was created (a video deleted and uploaded again with the same id), except a `transcode.complete`.
  - `handleWebhook` in `@devultur/core` takes `ordersProcessingEvents: true` to ignore a transcode or captions event older than the last one it applied. It stores four more fields in your record, so it's off by default.

  A queued webhook event whose scope a plugin can't resolve (its database is down) waits as after a failed attempt. It used to retry the whole batch at once, and could end in the dead-letter queue within a minute.

- [#141](https://github.com/devultur/devultur/pull/141) [`ca9e8e7`](https://github.com/devultur/devultur/commit/ca9e8e756b0d400f80c16be6b1ef963b8fc5a26f) Thanks [@demarchenac](https://github.com/demarchenac)! - Store an image optimized instead of the uploaded file. `uploadRules.image.optimize` (or `optimize` on one upload, or `upload.optimize` in the Convex config) takes `{ format: "webp" | "avif", maxWidth?, maxHeight?, quality? }`. The original is thrown away. SVG, GIF and animated images stay as they are, and so does a PNG or a JPEG that wouldn't get smaller. Images over 4 megapixels, AVIFs over about one and images in Display P3 need the Cloudflare Images binding (`IMAGES`).

  `uploadFile` in `@devultur/core` returns the size of what was stored, and `uploadFileWithProgress` resolves to the Worker's answer (null for a pre-signed URL).

  TypeScript: `uploadFileWithProgress` used to resolve to nothing. Code that declares its result as `Promise<void>` has to say `Promise<unknown>`, or await it.

  A single upload whose client leaves once every byte is sent is stored anyway.

## 1.13.0

### Minor Changes

- [#136](https://github.com/devultur/devultur/pull/136) [`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0) Thanks [@demarchenac](https://github.com/demarchenac)! - Know what happened to a download link. `createDownloadLink` takes `metadata` (who the link is for), and a webhook that lists them gets `download.started`, `download.finished` (with `isComplete` and `bytesSent`) and `download.rejected`. In Convex, `registerDevulturWebhook` runs your `onDownload` mutation once per event; the component's own route acknowledges them.

  TypeScript: `WebhookEvent` has three more types. Code that finds the last type by elimination (`if (event.type === "media.deleted") … else …`) has to name it.

  Update `@devultur/convex` before you list these events for a webhook that points at the component's route: earlier versions answer `400` to them. In general, update it before the Worker: `onDownload` refuses a `reason` it doesn't know.

- [#137](https://github.com/devultur/devultur/pull/137) [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51) Thanks [@demarchenac](https://github.com/demarchenac)! - Make sure that a file is encrypted at rest. `requireEncryption` on `uploadAsset`, `uploadLargeFile`, `uploadFile`, `createUploadUrl` and `uploads.createToken` refuses the upload with `412 encryption_required`, before any byte is sent, when the file wouldn't be encrypted. `files.head(key)` now says whether the stored file is `encrypted`. Code that builds a `FileHead` itself, such as a typed mock, needs the new field.

## 1.12.1

## 1.12.0

## 1.11.2

## 1.11.1

### Patch Changes

- [#122](https://github.com/devultur/devultur/pull/122) [`0818749`](https://github.com/devultur/devultur/commit/08187497d641e8e9e390ceddda3e2f623fa7912f) Thanks [@demarchenac](https://github.com/demarchenac)! - A `Range` of an encrypted file can now be of any size. The Worker loaded the whole range in memory to decrypt it, and video players ask for everything from a byte on (`bytes=0-`), so a private video or file that didn't fit in the Worker's 128 MB failed to play or to resume. So did a transcode that streams its source. Now a range is decrypted as it goes out, and its first byte arrives sooner.

  An encrypted file downloaded whole also has its `Content-Length`, so a browser shows how much is left. And if R2 stops in the middle of one, the download is cut. It used to end as if the file were whole.

  Decrypting takes CPU time, around 15 ms per MB in our tests. If you encrypt files of more than 1 GB, raise [`limits.cpu_ms`](https://developers.cloudflare.com/workers/wrangler/configuration/#limits) in your Worker, whose default of 30 seconds a large download can reach.

## 1.11.0

## 1.10.1

## 1.10.0

### Minor Changes

- [#107](https://github.com/devultur/devultur/pull/107) [`f839cd2`](https://github.com/devultur/devultur/commit/f839cd2522d691e87b1c3b25513e31b7a594b2ae) Thanks [@demarchenac](https://github.com/demarchenac)! - `extractPdfText` reads scans with your own OCR engine (`ocr`): it draws the pages without text and the images of the others, and puts the words on the same lines as native text. `pages` reads only some of a document's pages, and `reconstructPdfTable` arranges a page in columns. A page whose text is drawn sideways now gives its lines in reading order.

## 1.9.0

### Minor Changes

- [#105](https://github.com/devultur/devultur/pull/105) [`e643662`](https://github.com/devultur/devultur/commit/e643662b35b0fe5064f18dd60a8967f348b03b23) Thanks [@demarchenac](https://github.com/demarchenac)! - Add an opt-in `@devultur/core/documents` entry that extracts a PDF's native text: per page, its visual rows with the text and box of each item, the page rotation and whether it needs OCR. It runs in Node.js, browsers and Cloudflare Workers, bundled or not. Requires the optional `pdfjs-dist` peer.

## 1.8.1

### Patch Changes

- [#103](https://github.com/devultur/devultur/pull/103) [`aac0438`](https://github.com/devultur/devultur/commit/aac0438c84f90f20bbb579af5824d13e2548cec2) Thanks [@demarchenac](https://github.com/demarchenac)! - Classify audio and text uploads as files in the Worker and send a file hint from the SDK for compatibility with older Workers. Direct storage now accepts common audio formats by default. Explicit file allowlists still apply.

## 1.8.0

### Minor Changes

- [#84](https://github.com/devultur/devultur/pull/84) [`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66) Thanks [@demarchenac](https://github.com/demarchenac)! - A `webhook.test` event to check a webhook endpoint. `sendTestWebhook(context, { scope? })` from `@devultur/self-host`
  sends one right away (never queued, whatever `events` the webhook lists) and returns its delivery record, also handed to
  `onWebhookDelivery`. `isWebhookTestEvent` and `WEBHOOK_TEST_EVENT` come from `@devultur/core`; `handleWebhook` and the
  Convex component acknowledge the event and apply nothing.

## 1.7.0

### Minor Changes

- [#63](https://github.com/devultur/devultur/pull/63) [`0ac0b0c`](https://github.com/devultur/devultur/commit/0ac0b0c13bb07848392f5494fbb6b5af2f710960) Thanks [@demarchenac](https://github.com/demarchenac)! - Add media lifecycle webhook events and Standard Webhooks signatures.

  - `media.deleted` and `media.changed` events in one envelope (`{ id, type, occurredAt, apiVersion, data }`), with
    `createWebhookEvent`, `isWebhookEvent`, `isMediaLifecycleEvent` and `isNewerEvent` (ties at the same time broken by
    id). Delivery is at least once and unordered: deduplicate by `id` and apply an event only when its `occurredAt` is
    newer.
  - `signWebhook` and `verifyWebhookSignature`: `webhook-id`, `webhook-timestamp` and `webhook-signature` headers,
    HMAC-SHA256, several signatures during a secret rotation, a timestamp tolerance and a constant-time compare.
  - `router.verifyWebhook(payload, { signingSecret, headers, secret? })` and `authenticateWebhook` verify a signed
    request and return its envelope; a request with `Authorization: Bearer <secret>` is still accepted.
    `router.handleWebhook`, `WebhookVerifyOptions` and `createHTTPWebhookHandler` are unchanged.
  - `handleWebhook` applies `media.deleted` (through a new `remove` callback) and `media.changed` (the `lock` and
    `etag`), ignoring an event older than the last one applied, and unwraps transcode and captions events sent in the
    envelope.
  - `media.deleted` says why in `reason`: `api`, `grant` (a download grant's delete, with the grant's public id in
    `grantId`), `prefix`, `purge` or `expired`.

## 1.6.1

## 1.6.0

### Minor Changes

- [#68](https://github.com/devultur/devultur/pull/68) [`c8bc99d`](https://github.com/devultur/devultur/commit/c8bc99dbbd4e904ed6735ef26de668d7eb239501) Thanks [@demarchenac](https://github.com/demarchenac)! - Download grants: a capability over one private file that another system can use to issue short download links, without holding a credential of the Worker.

  - `files.createDownloadGrant(key, { expiresIn?, link?: { maxExpiresIn?, maxUses? }, maxLinks?, canDelete?, metadata? })` returns the grant (`dvg_…`, shown once) and its public id (`dgr_…`). It lives as long as its file (30 days at most without a TTL) and dies with it, including when the key is overwritten. `files.listDownloadGrants(key)` and `files.revokeDownloadGrant(id)` manage them.
  - `createGrantClient(grant, baseUrl)` is what the grant's holder uses: `head()` (with `encrypted`, the grant's `metadata` and its expiry), `createDownloadLink()` within the caps (`400 link_exceeds_grant`, `410 grant_exhausted`), `delete()` when the grant allows it (behind the lock guard) and `revoke()`. The grant travels only in `Authorization: Bearer`; in `?token=` it's refused (`401 grant_in_query`).
  - `DownloadLink` gains `id`, the link's opaque id.
  - `@devultur/self-host`: the `DownloadGrants` Durable Object (binding `DOWNLOAD_GRANTS`, a `v2` migration with `new_sqlite_classes = ["DownloadGrants"]`), routes `/v1/token/grant` (owner) and `/v1/grant/*` (bearer) in `downloadLinks()`, the `authorizeGrant` plugin hook, `download-grant` as a `CredentialKind`, and `issuedGrant`, `revokedGrant` and `grantDeletedKey` in the route result. Without the binding the grant routes answer `501`.
  - `@devultur/convex`: the new error codes, with English and Spanish labels.

## 1.5.2

### Patch Changes

- [#60](https://github.com/devultur/devultur/pull/60) [`f12aef1`](https://github.com/devultur/devultur/commit/f12aef1e5f998560f0c9f54f21b44e9d728add51) Thanks [@demarchenac](https://github.com/demarchenac)! - A smaller shared chunk behind `@devultur/convex/react/hooks`, and `useCanDeliver()`.

  - The contexts and the hooks that only read them (`useDevultur`, `useDevulturOptional`, `useDevulturApi`, `useDevulturProgress`, `useCanDeliver`) now sit in a chunk of their own, apart from `useMediaUrl`, `useVideoProps` and `@devultur/core`'s URL helpers. An app that imports `useDevulturOptional` from `@devultur/convex/react/hooks` and lazy-loads `@devultur/convex/react` now loads 0.4 kB gzipped of devultur code up front instead of 3.2 kB (minified, with Rolldown). The contexts are still the same objects in both entries.
  - `useCanDeliver()`, from `@devultur/convex/react/hooks` and `@devultur/convex/react`, is `true` only under a provider with a non-empty `baseUrl`, where `useMediaUrl`, `useVideoProps` and `url()` can build URLs. `useDevulturOptional()` is non-null under a `<DevulturProvider>` without `baseUrl` too. A private media also needs the viewer token, which `tokenStatus` reports.

## 1.5.1

### Patch Changes

- [#58](https://github.com/devultur/devultur/pull/58) [`34a247d`](https://github.com/devultur/devultur/commit/34a247da4d7c6c33fa82ca13ac16946c70f169d2) Thanks [@demarchenac](https://github.com/demarchenac)! - Shipped guides, a lightweight hooks entry, typed function results and Node-resolvable component imports.

  - Each package ships the guides its README links to, in `docs/guides/` (`@devultur/react` and `@devultur/convex` ship `video-player.md`). The READMEs name the shipped path next to the GitHub link.
  - `@devultur/convex/react/hooks` exports `DevulturContext`, `DevulturApiContext`, `DevulturProgressContext`, `useDevultur`, `useDevulturOptional`, `useDevulturApi`, `useDevulturProgress`, `useMediaUrl` and `useVideoProps` without the components or Convex's client: an app importing only `useDevulturOptional` from it bundles under 1 kB gzipped. They are the same objects `@devultur/convex/react` exports (which now exports the contexts too), so a provider from one fills the hooks of the other.
  - The functions `defineDevulturFunctions` and `Devultur.exposeApi` register return the component's results instead of `any`: `getMedia` is a `MediaDocument | null` (a `MediaRecord` with `_id` and `_creationTime`), `listMediaPage` and `searchMedia` a `PaginationResult<MediaDocument>`, and so on (`DevulturFunctionResults`). The `Devultur` methods that returned `any` are typed the same way. Arguments are unchanged. Nothing changes at runtime, but code that relied on `any` (an unguarded `null`, a field the record doesn't have, or an app type the results don't match) now fails to compile.
  - The compiled component (`dist/component`) imports its own modules with a `.js` extension, so convex-test runs it from `node_modules` without `server.deps.inline`.

## 1.5.0

## 1.4.3

## 1.4.2

## 1.4.1

### Patch Changes

- [#50](https://github.com/devultur/devultur/pull/50) [`0fb3251`](https://github.com/devultur/devultur/commit/0fb3251b16689ee3558b793b7d4bb2dfb64bc051) Thanks [@demarchenac](https://github.com/demarchenac)! - `DevulturMedia.tags` is a `string[]` again instead of a `readonly string[]`, so a media reference returned by an upload can be passed to a mutation whose argument uses `dv.media()`. Under 1.4.0 that failed to typecheck with TS2322.

## 1.4.0

### Minor Changes

- [#45](https://github.com/devultur/devultur/pull/45) [`d4caa15`](https://github.com/devultur/devultur/commit/d4caa159ef2f45defc75a3f3e93f7ef4e18c225f) Thanks [@demarchenac](https://github.com/demarchenac)! - Record and edit media metadata.

  - The Worker reads an image's width and height from its header bytes on a single PUT (PNG, JPEG, GIF, WebP, AVIF),
    keeps them in the object's metadata and returns them on GET/HEAD (`x-devultur-image-width` / `-height`,
    `IMAGE_WIDTH_HEADER` / `IMAGE_HEIGHT_HEADER`). `files.head()` returns them as `width` / `height`.
  - The component's `media` records gain optional `title`, `alt`, `tags`, `pageCount` and `searchText` (title and
    filename, lowercased, behind a `search_text` search index). Records from before stay valid; no migration.
  - `confirmUpload` records the Worker's image size over the client's, and takes an optional `pageCount` (PDFs). The
    client's `width`, `height` and `pageCount` are hints: whole numbers from 1 to 100,000; another value is dropped
    (and logged) and the upload is recorded without it.
    `upload(file, { pageCount })` passes it, and `countPdfPages(file)` from `@devultur/convex/pdfjs` counts it with pdf.js.
  - `updateMediaMeta({ key, title?, alt?, tags? })`, in `defineDevulturFunctions` (guarded) and `Devultur.exposeApi`, and
    `devultur.updateMediaMeta(ctx, args)` from your server. Trimmed, tags deduplicated; title up to 200 characters, alt up
    to 1,000, up to 20 tags of 50. `invalid_media_metadata` has English and Spanish labels.
  - `DevulturMedia`, `dv.media()` and `mediaFromRecord` gain optional `title`, `alt`, `tags`, `sizeBytes`, `duration` and
    `pageCount`. `<Image>` uses `media.alt` when no `alt` is passed.

## 1.3.2

## 1.3.1

## 1.3.0

### Minor Changes

- [#35](https://github.com/devultur/devultur/pull/35) [`beea095`](https://github.com/devultur/devultur/commit/beea095) Thanks [@demarchenac](https://github.com/demarchenac)! - Uploads are checked against their declared Content-Type. The Worker reads the first 4 KB of the plaintext and compares
  them with a signature table (PDF, PNG, JPEG, GIF, WebP, AVIF, HEIF, MP4/MOV/M4A, WebM/Matroska, MP3, Ogg, WAV, FLAC,
  zip-based documents, plain text, CSV and JSON). Types outside the table keep their declared type, and a transcode's
  outputs, written with the runner's own types, are never checked.

  **The default (`contentSniffing: "scriptable"`) only rejects markup:** a "PDF", image or text upload that is really
  HTML, SVG or XML answers `415 content_type_mismatch` (with `declared` and `detected`) and stores nothing. Any other
  mismatch is stored with its declared type, as before. Every mismatch is logged as
  `[content-sniff] {declared, detected, key, action}`. You can opt into `"reject"` (415 for every mismatch),
  `"octet-stream"` (a mismatching single PUT is stored as `application/octet-stream`) or `"off"` with
  `defaultPlugins({ contentSniffing })`. The security guide lists the real files the stricter modes turn away.

  For a multipart upload, every upload of part 1 is checked: a rejected one aborts the upload and deletes its pending
  upload and encryption key. `complete` answers `409 content_unverified` unless it names the part 1 that was checked.
  `uploadMultipart` (`@devultur/core`) makes up to 3 attempts at a complete that gets `content_unverified`, with a
  growing delay.

  Delivery also adds `Cross-Origin-Resource-Policy: cross-origin` to public media, and the sandbox policy for risky types
  is now `Content-Security-Policy: sandbox; default-src 'none'`.

## 1.2.0

## 1.1.0

### Minor Changes

- [#20](https://github.com/devultur/devultur/pull/20) [`4bb7223`](https://github.com/devultur/devultur/commit/4bb722383ee58ecd123db448fc487638c46f3e21) Thanks [@demarchenac](https://github.com/demarchenac)! - Typed object lock client.

  - `createWorkerClient(...).lock` has `get`, `set`, `hold`, `release`, and `holdAll` / `releaseAll`, async iterators that follow the cursor or split a long key list into pages.
  - `createUploadUrl`, `uploadFile`, `uploads.uploadAsset` and `uploads.createToken` accept `lock` / `hold`.
  - The router refuses a lock in direct-storage mode, since a presigned PUT can't enforce one.
  - Refusals surface as `DevulturApiError` with `code` and `details`.
  - The types are re-exported from `@devultur/server`.
  - `@devultur/convex` adds `lock` / `hold` to the component's `createUploadUrl`, plus server-only component actions `lock.getLock`, `lock.setLock`, `lock.setHold` and `lock.releaseHold` (keys only).
  - The `Devultur` class gains `createUploadUrl`, `getLock`, `setLock`, `setHold` and `releaseHold`, and `exposeApi` takes a config-level `upload.lock`.

  **Behavior change in `@devultur/convex`:** when the Worker refuses a request, every component action now throws a `ConvexError` with `data: { code, message, status, details? }`. Before, it threw a plain `Error`. Apps can read `error.data.code` (for example `retention_active` or `lock_conflict`) across the component boundary, or use the new `isDevulturError` / `devulturErrorOf` helpers. Code that matched on `error.message` should switch to `data.code`.

- [#14](https://github.com/devultur/devultur/pull/14) [`240b366`](https://github.com/devultur/devultur/commit/240b366d7b5134bca0927d7b7a4d885ad088d879) Thanks [@demarchenac](https://github.com/demarchenac)! - Add object lock types and rules: `Retention` (`governance` or `compliance`, a fixed `until` or a `period`, and `derivatives`) and `hold`, resolved with `resolveLock` (resource override, then app default, then off) and validated with `validateLock`. Pure helpers `effectiveUntil`, `isLocked` and `canChange` implement the expiry and change rules. `DevulturApiError` gains `details` with the response body's extra fields, such as the `key`, `mode`, `until` and `hold` of a `409 retention_active`. The Worker doesn't enforce locks yet.

### Patch Changes

- [#24](https://github.com/devultur/devultur/pull/24) [`7c3f197`](https://github.com/devultur/devultur/commit/7c3f197f67b8f8254b2376c7f7f8b6fac3659dc8) Thanks [@demarchenac](https://github.com/demarchenac)! - Every upload is recorded in the Convex component, and `upload()` reports its progress.

  - `listMedia` lists images and files too, not only videos: a new `confirmUpload` action (`devultur.confirmUpload(ctx, { key })`, and in `Devultur.exposeApi`) records an upload once the Worker finds its bytes, and `createUploadUrl` schedules the same check for 25 hours later, for uploads nobody confirmed. An abandoned upload is never recorded. Filter with `listMedia({ type: "image" | "video" | "file" })`; `devultur.listMedia(ctx)` and `mediaFromRecord(record)` turn rows into `DevulturMedia` references.
  - `listMediaPage({ type?, paginationOpts })` pages the library newest first on a new `by_type` index (`devultur.listMediaPage(ctx, ...)`, and in `Devultur.exposeApi`). `listMedia` is unchanged and unbounded.
  - Media records gain optional `visibility`, `objectKey`, `width` and `height` fields. Existing records stay valid: nothing to migrate.
  - `deleteMedia` drops an image's or a file's record once the Worker deleted the object. `createMedia` is idempotent per key.
  - `useDevultur().upload(file, { onProgress, signal })` reports `{ loadedBytes, totalBytes, fraction }` of the PUT (XHR, in parts for large files), can be aborted, confirms the upload when the provider's `api` has `confirmUpload`, and resolves to a `DevulturMedia` carrying the uploaded `key`. `useMediaUpload` confirms too and sets `key` as well.
  - `DevulturMedia` and `dv.media()` gain an optional `key` (the uploaded object's key). References stored without it stay valid; delivery paths never read it.
  - `uploadFileWithProgress` from `@devultur/react` takes `onBytes` for the same byte progress.

- [#25](https://github.com/devultur/devultur/pull/25) [`def83a3`](https://github.com/devultur/devultur/commit/def83a364ad03b1397805d6488af33bbf7a93252) Thanks [@demarchenac](https://github.com/demarchenac)! - Object lock fixes from a second security review:

  - **Edge cache:** an owner read (Worker secret) never reads or stores a public edge copy, and gets the private form of the file's `Cache-Control`, so an expired file and the `x-devultur-lock-*` headers never reach a shared cache. A copy's TTL is capped at the file's `expiresAt`, and a copy found past it is ignored (`410`).
  - **Lock records outlive deletes:** deleting or overwriting a file leaves its lock record in place, inert (it's bound to the replaced version). A hold or retention set on the new file right after the write is no longer lost.
  - **Bounded listings:** `GET /v1/assets` reads at most 32 lock records (`MAX_EXPIRED_LOOKUPS`) per page for expired entries. Past that, the page ends early with a cursor that resumes after its last entry.
  - **Derived files expire:** transcode outputs (HLS, MP4, thumbnails, poster, storyboard) inherit the earliest `expiresAt` of the video's raws, and captions the one of their source, so they answer `410` with it.
  - **Encryption keys of replaced versions:** an overwrite deletes the replaced version's key, and a delete sweeps the keys the object's versions left behind (never an asset nested under its path, nor an upload in flight).
  - **Unreadable lock records:** a lock record (or upload `lock` metadata) that can't be read stays held. A release is skipped with `lock_record_unreadable` (new `HoldSkip` reason in `@devultur/core`), and `PUT /v1/lock/<key>` answers `409 lock_record_unreadable`.
  - **Docs:** the expiry cleanup is the operator's to run (none ships), listings expose retention to whoever can list, and how to repair an unreadable lock record.

  **Upgrading:**

  - Purge the edge cache after deploying. Edge copies stored before 1.1.0 lack the expiry cap and can be served for up to 7 days.
  - Transcode outputs written before 1.1.0 carry no `expiresAt`, so they stay readable after their video's raw expires. Re-transcode or delete those videos to bring them in line.

- [#22](https://github.com/devultur/devultur/pull/22) [`54796f4`](https://github.com/devultur/devultur/commit/54796f4bf7f18ee7d510928552c7357649523f32) Thanks [@demarchenac](https://github.com/demarchenac)! - Object lock fixes from a security review:
  - **Nested assets:** deleting an asset no longer deletes the encryption keys of assets nested under its path.
  - **Stale lock records:** a lock record is bound to R2's per-write `version`, never the etag (the content's MD5, which repeats). A stale record can't free a re-uploaded file with identical bytes.
  - **Held periods:** while a hold is set, a retention `period` can't be swapped for an `until`. Compliance refuses it, and governance needs the privilege.
  - **Period bound:** a `period` is capped at 100 years, and an expiry that can't be computed is refused rather than failing with a 500.
  - **Bulk holds:** a hold by prefix skips the Worker's own `__lock/` and `__lock-audit/` records.
  - **Hook refusals:** a hold refused by `authorizeLockChange` is audited.
  - **Completion marker:** the durable transcode completion marker is written from the job's signed ticket, so it no longer depends on the 24 h launch record.
  - **Invalid release times:** a lock record with an invalid hold release time fails closed.
  - **Authenticated PUTs:** an authenticated `PUT /v1/upload/<key>` with no pending upload gets `config.lock` (originals only).
  - **Retention vs expiry:** these are now separate, as in S3 Object Lock. Retention preserves a file; it doesn't extend access to it.
    - Past `expiresAt`, viewers, public requests and download links get `410`, even for a retained file.
    - The owner (Worker secret) can still read a retained file, which isn't deleted until its lock ends.
    - `GET /v1/assets` lists expired-but-retained files with `expired: true` and `retainedUntil` or `hold: true` (new optional `AssetEntry` fields in `@devultur/core`).
    - A lock may now outlive `expiresAt`: the `400 lock_conflicts_expiry` refusal is gone.
  - **Conditional writes:** writes over an existing object are also pinned by its upload time, not only its etag.

## 1.0.3

### Patch Changes

- [#12](https://github.com/devultur/devultur/pull/12) [`1f6cc5a`](https://github.com/devultur/devultur/commit/1f6cc5a6982aed728b1e8c1b1d8299e7bf7e6252) Thanks [@demarchenac](https://github.com/demarchenac)! - Fix three gaps in the Convex component, and the same captioning bug in core:

  - Regenerate the component's `_generated` code: `ComponentApi` now matches the component's functions
    (`createUploadUrl` and `deleteVideo` take `visibility`, `updateMedia` takes `failureReason`, `retriable` and the
    `queued` status). A test now fails when `_generated` drifts from the source; `pnpm --filter @devultur/convex codegen`
    regenerates it.
  - A video transcoded without captions no longer stays in `captioning`: `transcode.complete` goes straight to `ready`
    unless requested captions are still pending (tracked in the new `captionsPending` field). A failed captions request
    stops the wait too.
  - Document that the app must mount the component with an `httpPrefix` (`app.use(devultur, { httpPrefix: "/devultur/" })`)
    for Convex to serve its webhook route at `https://<deployment>.convex.site/devultur/webhook`; `devultur-init` warns
    when an existing mount lacks it.
  - `handleWebhook` in `@devultur/core` follows the same rule: `transcode.complete` goes to `ready` unless the record has
    `captionsPending: true` (set it when you request captions), and `captions.complete` clears it.

## 1.0.2

## 1.0.1

### Patch Changes

- [#1](https://github.com/devultur/devultur/pull/1) [`7c049c2`](https://github.com/devultur/devultur/commit/7c049c2b7613c2f7b01b92692e43c1150e025d11) Thanks [@demarchenac](https://github.com/demarchenac)! - Add a package description and keywords so the packages show up in npm search with a summary
