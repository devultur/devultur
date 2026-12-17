# Upload zone parts

`@devultur/react/upload-zone` is a file upload as parts you put together and style however you like. Choosing,
dropping and pasting files is ui-sdk's [file input](https://github.com/vercel-labs/ui), with its `accept` and size
checks, keyboard support and announcements. The zone uploads each file it takes straight to your storage with a
pre-signed URL, shows its progress, and lets the person cancel, retry or remove it. Its behavior lives in
`@devultur/primitives` (the `uploadZone` primitive), so an agent can drive it too.

The parts work beside the all-in-one `UploadZone` from `@devultur/react` (see the [uploads guide](uploads.md));
import them from the `/upload-zone` entry.

## Put It Together

With no children, the zone renders a drop zone with a button and the list of uploads:

```tsx
import { UploadZone } from "@devultur/react/upload-zone";

function Attachments() {
  return (
    <UploadZone
      getUploadUrl={(file) => createUploadUrl({ filename: file.name, contentType: file.type })}
      onComplete={({ target }) => saveAttachment(target.id)}
      accept={["image/*", ".pdf"]}
      maxSize={50_000_000}
      multiple
    />
  );
}
```

`getUploadUrl` asks your server where to put a file: an endpoint that calls `media.createUploadUrl` (see
[pre-signed URLs](uploads.md#presigned-urls)) and returns its `{ url, key }`. Anything else it returns, like the media's
`id`, comes back in `onComplete({ id, file, target })`. Its second argument has a `signal` that aborts when the upload
is canceled. A large file to the Devultur worker goes in parts on its own.

Or compose the parts:

```tsx
import {
  formatFileSize,
  UploadZone,
  UploadZoneItemCancel,
  UploadZoneDropzone,
  UploadZoneItem,
  UploadZoneList,
  UploadZoneItemProgress,
  UploadZoneItemRemove,
  UploadZoneItemRetry,
  UploadZoneTrigger,
} from "@devultur/react/upload-zone";

<UploadZone getUploadUrl={getUploadUrl} accept="video/*" multiple>
  <UploadZoneDropzone>
    <p>Drop your videos here</p>
    <UploadZoneTrigger>Choose videos</UploadZoneTrigger>
  </UploadZoneDropzone>
  <UploadZoneList aria-label="Videos">
    <UploadZoneItem>
      {({ name, size, status, percent, error }) => (
        <>
          <span>{name}</span>
          <span>{status === "failed" ? error : `${percent}% of ${formatFileSize(size)}`}</span>
          <UploadZoneItemProgress />
          <UploadZoneItemCancel />
          <UploadZoneItemRetry />
          <UploadZoneItemRemove />
        </>
      )}
    </UploadZoneItem>
  </UploadZoneList>
</UploadZone>
```

- **`UploadZone`** holds the uploads. It takes the zone's options:
  - `getUploadUrl`, `onComplete`, `onError`;
  - `multiple` (without it, a new file replaces the one in the zone, canceling its upload);
  - `concurrency` (how many upload at once, 3 by default);
  - `disabled`, `labels`, `controller`.

  It also takes the file input's checks: `accept`, `maxFiles` (counting the files already in the zone), `maxSize`,
  `minSize`, `validate`, `onReject`, `directory`, `capture` and `announcement`.
- **`UploadZoneDropzone`** takes files dropped on it, or pasted while focus is inside it. It's ui-sdk's
  `FileInputDropzone`, so `target="document"` takes drops anywhere on the page.
- **`UploadZoneTrigger`** opens the file picker. Keep one beside a drop zone for keyboard and screen reader users.
- **`UploadZoneList`** renders its children once per upload, an `UploadZoneItem` by default. It's only there while
  there are uploads.
- **`UploadZoneItem`** is one upload, with `data-status`: `queued`, `uploading`, `done`, `failed` or `canceled`.
  - A function as `children` gets `{ id, name, size, type, status, percent, key, error, file, isActive, labels }`.
  - `file` is there for a preview: create an object URL and revoke it when the item goes.
- **`UploadZoneItemProgress`** is ui-sdk's `Progress`, named for its file. It shows while the upload waits or runs.
- **`UploadZoneItemCancel`** stops the upload and keeps it listed; it shows while the upload waits or runs.
- **`UploadZoneItemRetry`** uploads it again with a new URL, since a pre-signed one may have expired. It shows once the
  upload failed or was canceled.
- **`UploadZoneItemRemove`** takes it out of the list, canceling it if it runs. A stored file stays stored.

The buttons are named for their file ("Cancel uploading photo.png"). When one leaves with focus, focus moves on:
from Cancel to Retry and back, and from a removed line to the Remove of the line that took its place, else of the one
before it, else to the picker button, so pressing Enter again keeps removing and never cancels an upload. Screen
readers hear uploads as they end or are removed, what happens together in one message ("3 files uploaded. photo.png
failed to upload."), a failure interrupting. `labels` words all of it, the file input's own messages too: `uploaded`,
`uploadFailed` and `removed`, and `accepted` and `rejected` as the file input takes files or turns some down. A
function as `announcement` replaces the file input's messages.

Inside a ui-sdk `Field`, a disabled field disables the zone and its file input together.

## Style It

Import the default look once, in your global stylesheet:

```css
@import "@devultur/react/styles.css";
```

It takes the page's text color. Two variables tune it: `--dvltr-upload-accent` sets the progress bar (the text color
by default) and `--dvltr-upload-error` sets a failed line and a drop the zone won't take. Then style the parts:

| Part | Selector | State |
| --- | --- | --- |
| Zone | `[data-slot="upload-zone"]`, a group named `labels.zone` | `data-uploading`, `data-disabled` |
| Drop zone | `[data-slot="file-input-dropzone"]` | `data-dragging`, `data-drag-accept`, `data-drag-reject` |
| Picker button | `[data-slot="file-input-trigger"]` | `data-disabled` |
| List | `[data-slot="upload-zone-list"]` | |
| Line | `[data-slot="upload-zone-item"]` | `data-status`, `aria-busy` while uploading |
| Progress | `[data-slot="upload-zone-item-progress"]`, then ui-sdk's `progress-track` and `progress-indicator` | |
| Buttons | `[data-slot="upload-zone-item-cancel"]`, `…-item-retry`, `…-item-remove` | `disabled` |

Every part takes `className`, `style` and `render`, like ui-sdk's.

## Drive It From Outside

A controller adds files, cancels, retries or removes them, and reads the uploads from anywhere:

```tsx
import { createUploadZoneController, UploadZone } from "@devultur/react/upload-zone";

const [uploads] = useState(() => createUploadZoneController());

<button type="button" onClick={() => uploads.clear()}>Clear</button>
<UploadZone getUploadUrl={getUploadUrl} controller={uploads} multiple />
```

It has `add(files)`, `cancel(id)`, `retry(id)`, `remove(id)`, `clear()`, `getState()` and `subscribe(listener)`.
`add` skips the file input's checks (`accept`, `maxSize`, `minSize`, `validate`, `maxFiles`): check the files first.
A badge elsewhere on the page can count the uploads still running from `getState()?.uploads`; how far each one got is
`getState()?.progress[id]`, 0 to 100. `getState()` is undefined until the zone is on the page, and `subscribe` also
calls back as the zone comes and goes. While the zone is disabled, `add` does nothing and the rest throw.

## Let an Agent Use It

With ui-sdk's agent bridge (`createAgent()` from `@devultur/react/agent`), `agent.snapshot()` lists the zone, named
by `labels.zone`, with every upload's `id`, `name` and `status`, and `progress` by id. An agent can `cancel`,
`retry` and `remove` one by its id. It can't add files: a browser only opens the file picker for a person's own
click.

```ts
await agent.act({ steps: [{ ref: "c3", action: "retry", args: ["upload-2"] }] });
```

An id that isn't there, or a file in the wrong state, fails with what is: `No upload "upload-9". Uploads: upload-1
(photo.png).` or `Upload "upload-1" (photo.png) is done: only a waiting or uploading one can be canceled.`

## In Spanish

`@devultur/convex/locales/es` exports `uploadZoneLabels` (and `es-formal` for «usted»):

```tsx
import { uploadZoneLabels } from "@devultur/convex/locales/es";

<UploadZone labels={uploadZoneLabels} getUploadUrl={getUploadUrl} />
```
