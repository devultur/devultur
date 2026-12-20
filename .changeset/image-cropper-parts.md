---
"@devultur/primitives": minor
"@devultur/react": minor
---

An image cropper as parts: `@devultur/react/image-cropper` (`ImageCropper`, `ImageCropperViewport`,
`ImageCropperImage`, `ImageCropperSelection`, `ImageCropperGrid`, `ImageCropperHandle`, `ImageCropperZoom`,
`ImageCropperRotate`, `ImageCropperFlip`, `ImageCropperConfirm`) on ui-sdk's image cropper, which moves and resizes
the selection or pans and zooms the image under it (`mode="frame"`), with the keyboard, a pinch or the wheel, and
turns and flips the image. The root takes the picked file, or a URL, as its `src`. `ImageCropperConfirm` bakes the
crop into a file for `onCrop`, on the new `imageCropperConfirm` primitive: one confirm at a time, kept `pending`,
which an agent waits for, until a Promise `onCrop` returns, like an upload's, settles; `onReject("too_small")` for
an image narrower than `minWidth`; and `onError`. An agent can crop and confirm.

`bakeCroppedImage` now cuts with ui-sdk's `cropImage`: it takes the crop's `rotation`, `flipX` and `flipY`, a
`shape: "circle"` that keeps the corners clear, a URL as well as a file, and an SVG, and names the file for what the
browser wrote, PNG where it can't write WebP. `CropRect` is ui-sdk's `ImageCrop`, so a crop from before still works.
The all-in-one `ImageCropper` is unchanged.
