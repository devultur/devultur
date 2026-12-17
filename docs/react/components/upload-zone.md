# UploadZone

Choose, drop or paste files. The default layout shows a picker and an upload list with progress, cancel, retry and remove controls. Import the shared styles once in your global CSS.

```css
@import "@devultur/react/styles.css";
```

```tsx
import { UploadZone, type UploadTarget } from "@devultur/react";

export function Attachments() {
  return (
    <UploadZone
      multiple
      accept={["image/*", ".pdf"]}
      maxSize={10_000_000}
      getUploadUrl={async (file, { signal }) => {
        const response = await fetch("/api/upload-url", {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, contentType: file.type }),
        });
        if (!response.ok) throw new Error("Could not get an upload URL");
        return response.json() as Promise<UploadTarget>;
      }}
      onComplete={({ target, file }) => console.log(file.name, target.key)}
      onReject={(items) => console.log(items.map(({ file, reasons }) => [file.name, reasons]))}
      onError={({ file, error }) => console.error(file.name, error)}
    />
  );
}
```

Your server returns an upload target with a presigned `url` and optional `key`. Other fields on the target also reach `onComplete`. Without `multiple`, the next file replaces the current one and cancels any transfer in progress. With `multiple`, `concurrency` defaults to 3.

## Migration

| Previous API | Current API |
| --- | --- |
| `onUploadUrl(file)` | `getUploadUrl(file, { signal })` |
| `onComplete({ key, file })` | `onComplete({ id, file, target })` with `target.key` |
| `onError(error)` | `onReject(items)` for validation and `onError({ id, file, error })` for transfer failures |
| `metadata` | Include application metadata in the request you make from `getUploadUrl`. The old prop was unused. |
| `onProgress` | Render the individual file's `percent` in `UploadZoneItem` or read the controller's progress by upload ID. |
| `UploadZoneRenderProps`, `getRootProps`, `getInputProps` | Compose `UploadZoneDropzone`, `UploadZoneTrigger` and `UploadZoneList`. A function as children receives `UploadZoneState`. |
| `useUpload` | Use `createUploadZoneController()` with a mounted zone or call `uploadFileWithProgress(url, file, { signal, onProgress })` directly. |

Custom children replace the default layout. Import the parts from `@devultur/react/upload-zone`. See the [parts guide](../../guides/upload-zone-parts.md) for validation, accessibility, styling and Spanish labels, and the [uploads guide](../../guides/uploads.md) for the server flow.
