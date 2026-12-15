---
"@devultur/react": minor
"@devultur/primitives": minor
"@devultur/convex": minor
---

**Breaking React API changes.** `ImageCropper` at the package root and in `@devultur/react/image-cropper` now
share one implementation. Import `@devultur/react/styles.css` once. Replace `file` with `src` and
`minSourceWidth` with `minWidth`. The default layout has a resizable box and a confirm button. For the previous
fixed frame, set `mode="frame" maxZoom={3}`.

Custom children replace the layout. Replace `ImageCropperRenderProps` with the zoom and confirm parts. Each
confirm inherits encoding options and callbacks from the root and can override them individually. The root's
`className` includes the controls. Use `--dvltr-crop-max-height` to limit the viewport.

In `CropUpload`, rename `minSourceWidth` to `minWidth` and `cropperClassName` to `className`. It now accepts
`quality` and `onError`. Both Spanish locale entries export `imageCropperLabels` and `cropUploadLabels`.
