# Uploads

Generate presigned upload URLs and use the UploadZone component — styled or headless.

Uploads go straight from the browser to R2 using a short-lived presigned URL that
your server generates. Your backend never handles the file bytes.

## Audio and text files

The Worker classifies `audio/*` and `text/*` as files. Both `uploadFile()` and
`createUploadUrl()` send the file kind automatically, including to older Workers.
The Worker applies the project's file size, visibility and MIME rules.

```typescript
const upload = await media.createUploadUrl({
  filename: "interview.mp3",
  contentType: "audio/mpeg",
});
```

For direct storage, enable the file route. Its default MIME list includes MP3, WAV,
plain text and CSV. To restrict formats, set an explicit list such as
`file({ maxSize: "10MB", accept: ["text/csv"] })`. MIME parameters such as
`charset=utf-8` stay on the upload and are ignored when matching the type.

## Presigned URLs

```typescript
// Server: generate upload URL
const { url, id, kind, visibility } = await media.createUploadUrl({
  filename: "lesson1.mp4",
  contentType: "video/mp4",
});

// Client: upload the file (no auth needed — presigned URL)
await fetch(url, {
  method: "PUT",
  headers: { "Content-Type": file.type },
  body: file,
});

// Store a typed reference — this is what you persist, transcode, deliver, and render.
const video = { id, kind, visibility, filename: "lesson1.mp4" };
```

`createUploadUrl` returns the resolved `id`, `kind`, and `visibility`. Together with
the filename they form a **`DevulturMedia`** reference. Store the reference, not a
URL: the delivery path is derived from it, so it never goes stale. See [Media
references & delivery](media-references.md).

## Visibility

`visibility` defaults per type from your router config; override it per upload:

```typescript
// A private course workbook, regardless of the router default:
const workbook = await media.createUploadUrl({
  filename: "module-1.pdf",
  contentType: "application/pdf",
  visibility: "private",
});
```

Resolution order: **upload override → router default → `private`**. Nothing is
public without an explicit decision.

## Content verification

The Worker checks a file's first bytes against the `contentType` it was created with. By default it only refuses
markup under an inert type: a PNG that is really an SVG, or a PDF that is really an HTML page, gets
`415 content_type_mismatch` and nothing is stored. Any other mismatch (a JPEG saved as `.png`) is stored with its
declared type and logged.

```typescript
const res = await fetch(url, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
if (res.status === 415) {
  const { declared, detected } = await res.json(); // e.g. "application/pdf", "html"
  // Tell the user the file isn't what its extension says.
}
```

For a large (multipart) upload, part 1 is checked and a rejected one aborts the whole upload. `uploadToCapabilityUrl`
(`@devultur/core`) throws a `DevulturApiError` with `code: "content_type_mismatch"`, and `@devultur/react`'s uploads an
`UploadHttpError` with `status: 415`. Types the Worker can't check are kept as declared. The Worker's
`contentSniffing` rule can reject every mismatch, store mismatches as `application/octet-stream`, or turn the check off:
see [Content verification](security.md#content-verification).

## UploadZone component

`UploadZone` handles drag-and-drop, progress and the presigned PUT. Import `@devultur/react/styles.css` once
in your global stylesheet for the default appearance.

```tsx
import { UploadZone } from "@devultur/react";

function VideoUpload() {
  return (
    <UploadZone
      getUploadUrl={async (file) => {
        const res = await getUploadUrl({ filename: file.name, contentType: file.type });
        return { url: res.url, key: res.key };
      }}
      onComplete={({ target }) => console.log("Uploaded", target.key)}
      accept={["video/mp4", "video/quicktime"]}
    />
  );
}
```

## Headless mode

Compose the [upload zone parts](upload-zone-parts.md) to customize the controls and show progress for each file.

```tsx
import { UploadZone, UploadZoneDropzone, UploadZoneList, UploadZoneTrigger } from "@devultur/react/upload-zone";

<UploadZone getUploadUrl={getUploadUrl} onComplete={handleComplete}>
  <UploadZoneDropzone>
    Drop a video here or <UploadZoneTrigger>Choose a file</UploadZoneTrigger>
  </UploadZoneDropzone>
  <UploadZoneList />
</UploadZone>
```
