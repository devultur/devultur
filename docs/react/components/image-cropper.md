# ImageCropper

Give the cropper a picked file, a Blob or a URL. Confirming produces a new file and leaves the original alone.
Import the styles once in your global stylesheet.

```css
@import "@devultur/react/styles.css";
```

```tsx
import { ImageCropper } from "@devultur/react";

export function Cover({ file, save }: { file: File; save: (cover: File) => Promise<void> }) {
  return (
    <ImageCropper
      src={file}
      aspectRatio={16 / 9}
      minWidth={640}
      maxWidth={1280}
      onCrop={save}
      onReject={() => window.alert("Choose a larger photo.")}
      onError={(error) => window.alert(error.message)}
    />
  );
}
```

The default box has a movable selection, grid, eight resize handles and a confirm button. In `mode="frame"`,
pan the image under a fixed selection and adjust the zoom slider. For an avatar, set `aspectRatio={1}`,
`shape="circle"` and `outputFormat="png"` to keep the corners transparent. A remote URL must allow anonymous
CORS access. The default layout sets `crossOrigin="anonymous"` on the image. The frame's default zoom
limit is 10×. Set `maxZoom` to choose a different limit.

Pass `defaultCrop` for an initial selection in image pixels or `crop` to control it. A file and a Blob
use the same coordinates as a URL. If you call `details.cancel()` in `onCropChange` during `image-load`,
the cancelled selection does not trigger `onCropCommit` and confirmation stays disabled until a selection
is accepted for that photo. When the first load is cancelled without an existing crop, the
editor disables the selection and zoom controls. Provide a controlled crop or load another photo
to enable editing. Replacing an image offers a fresh initial selection even if its coordinates
match the previous one. If you cancel a replacement's proposed selection and immediately supply a
different one with `controller.setCrop`, the accepted alternative can be confirmed. If the original selection no longer fits
the new photo, returning a handle to its starting point or cancelling a drag restores the last accepted
selection on the new photo. If you remount the image element after rejecting a selection,
confirmation stays disabled.

To snap a selection to a grid, adjust the coordinates in `onCropChange` and pass them back as `crop`.
In box and frame modes, `onCropCommit` uses the adjustment once the editor has received it.
Returning a zoom slider or wheel gesture to its starting selection skips the save. A different
selection accepted by the editor at the end of the gesture is saved once. Changing the photo
discards a pending save from the old photo, even if you return to its URL. Starting a pan or pinch
finishes a pending zoom first, so cancelling the new gesture preserves that zoom. If you zoom
while holding a finger still, lifting that finger also preserves the zoom. Cancelling a separate
edit leaves the accepted zoom pending until its normal commit. This also applies when the
owner declines the edit by passing the previous selection back as a new object.

Consecutive controller calls in the same turn build on the last requested crop. A return value of
`true` means the change was requested. The owner can still reject it. Use `details.cancel()` to
reject a step immediately so the next call skips it. To use a crop adjusted by the parent as the basis
for the next step, issue that step after the adjusted crop renders.

For a controlled command issued from a React effect, wait for the owner to render the new
selection before relying on the commit. The owner can still adjust or reject the proposal.
If the editor closes on release, make sure it renders the updated `crop` before closing. A parent
state change batched with unmounting never reaches the editor. In that case, the callback can
only report the last selection the editor saw.

`minWidth` limits the crop in source pixels. If the image cannot supply that width, confirming calls
`onReject("too_small")`. This also applies after a quarter turn or when a controlled crop extends past the
image. `maxWidth` caps the output width at 2048 by default. The default encoder requests WebP
at quality 0.82. Check the returned file's type because a browser can fall back to PNG.

The button stays busy until encoding and any promise returned by `onCrop` settle. `onError` handles encoding
errors and a thrown or rejected callback. Replacing the image or removing the button before encoding finishes
discards the pending result. Once your callback has the file, your app owns its upload.

## CropUpload with Convex

Inside your `DevulturProvider`, use `CropUpload` from `@devultur/convex/react` to pick, crop and upload.
Import `@devultur/convex/styles.css` once, which includes the React styles. Supply a trigger through the
children function. The built-in controls offer zoom up to 3×, confirmation and cancellation.

```tsx
import { CropUpload } from "@devultur/convex/react";
import { cropUploadLabels } from "@devultur/convex/locales/es";

export function Avatar() {
  return (
    <CropUpload
      aspectRatio={1}
      maxWidth={512}
      quality={0.9}
      labels={cropUploadLabels}
      onError={(error) => window.alert(error.message)}
      onComplete={(media) => console.log(media.id)}
    >
      {({ pickFile, pendingFile, state }) => (
        <>
          <button type="button" disabled={!!pendingFile || state.phase === "uploading"} onClick={pickFile}>
            Elegir foto
          </button>
          {state.phase === "failed" && <p role="alert">{state.message}</p>}
        </>
      )}
    </CropUpload>
  );
}
```

Use `onReject` for a small selection and `onError` for a crop failure or an exception or rejection from
`onComplete`. The latter runs after the upload has succeeded, so the uploaded file stays available.
Transfer errors appear in
`state.phase === "failed"`. Both `@devultur/convex/locales/es` and `@devultur/convex/locales/es-formal`
export `cropUploadLabels` and `imageCropperLabels`. Pass the latter to `ImageCropper` to localize its default
controls and spoken crop dimensions.

## Migration

- Replace `file` with `src` on `ImageCropper`. To keep the previous fixed frame use `mode="frame" maxZoom={3}`.
- Rename `minSourceWidth` to `minWidth` on both components. It constrains resizing and zoom as well as confirmation.
- Rename `cropperClassName` to `className` on `CropUpload`. On both components this class covers the cropper
  and its controls. Set `--dvltr-crop-max-height` to limit the viewport height.
- Custom children replace the entire layout. Replace `ImageCropperRenderProps` with
  [the parts](../../guides/image-cropper-parts.md). Use `ImageCropperZoom` or the cropper controller's
  `setZoom`, and `ImageCropperConfirm` or its controller's `confirm`. The confirm's children function reads
  `pending` in place of `isBaking`. The root's children function receives the cropper state.
- Set encoding options and callbacks once on the root. Each confirm can override individual defaults.
