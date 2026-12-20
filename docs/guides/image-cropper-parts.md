# Image cropper parts

`@devultur/react/image-cropper` is an image cropper as parts you put together and style however you like. Choosing
the crop is ui-sdk's [image cropper](https://github.com/vercel-labs/ui): it moves and resizes a selection over the
image, or pans and zooms the image under a still one, with the mouse, a finger, a pinch, the wheel or the keyboard,
and turns and flips the image. `ImageCropperConfirm` bakes the crop into a file you upload. Its behavior lives in
`@devultur/primitives` (the `imageCropperConfirm` primitive and `bakeCroppedImage`), so an agent can crop and confirm
too.

`@devultur/react` and `@devultur/react/image-cropper` export the same `ImageCropper`. Without children it shows
the image, selection, grid and confirm button, with eight resize handles in box mode or a zoom slider in frame
mode. Import `@devultur/react/styles.css` once. See [ImageCropper](../react/components/image-cropper.md) for
the default layout, labels and migration notes.

Children replace the layout. A children function receives the SDK's cropper state. Each `ImageCropperConfirm`
inherits `outputFormat`, `maxWidth`, `quality`, `onCrop`, `onReject` and `onError` from the root. Props on a
confirm override those defaults individually.

## Put It Together

Give the root the file someone picked as its `src`, and confirm with `ImageCropperConfirm`:

```tsx
import {
  ImageCropper,
  ImageCropperConfirm,
  ImageCropperGrid,
  ImageCropperHandle,
  ImageCropperImage,
  ImageCropperRotate,
  ImageCropperSelection,
  ImageCropperViewport,
} from "@devultur/react/image-cropper";

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

function CoverPhoto({ file, onDone }: { file: File; onDone: (cover: File) => void }) {
  return (
    <ImageCropper aria-label="Cover photo" src={file} aspectRatio={16 / 9} minWidth={1280}>
      <ImageCropperViewport>
        <ImageCropperImage alt="Your cover photo" />
        <ImageCropperSelection>
          <ImageCropperGrid />
        </ImageCropperSelection>
        {HANDLES.map((position) => (
          <ImageCropperHandle key={position} position={position} />
        ))}
      </ImageCropperViewport>
      <ImageCropperRotate>Rotate</ImageCropperRotate>
      <ImageCropperConfirm onCrop={onDone}>Save cover</ImageCropperConfirm>
    </ImageCropper>
  );
}
```

`src` takes a file, shown through an object URL the root lets go of once the file changes or the cropper leaves, or a
URL, like the photo someone has now: `src={picked ?? photoUrl}`. What shows is what the confirm bakes. Raster images
and SVG work; give an SVG its own `width` and `height`: without them browsers show it at 300 by 150, and Chromium
and Safari bake it shifted. A hidden `<Activity>` lets a file's URL go too, so showing it again loads the image anew,
at the default crop.

The confirm reads a URL as an `<img>`, so its server has to allow it (CORS). Load the shown image the same way, or
Chromium may bake from a copy it cached without CORS and fail:

```tsx
<ImageCropperImage alt="Your photo" crossOrigin="anonymous" />
```

For an avatar, set `mode="frame"`: the selection stays put and as large as it fits, and the image pans under it with a
drag and zooms with the wheel, a pinch or `ImageCropperZoom`. Handles don't show in a frame.

```tsx
<ImageCropper aria-label="Profile photo" src={file} mode="frame" aspectRatio={1} shape="circle" maxZoom={4}>
  <ImageCropperViewport>
    <ImageCropperImage alt="Your profile photo" />
    <ImageCropperSelection />
  </ImageCropperViewport>
  <ImageCropperZoom />
  <ImageCropperConfirm onCrop={uploadAvatar} maxWidth={512} outputFormat="png">
    Save photo
  </ImageCropperConfirm>
</ImageCropper>
```

The root takes every option of ui-sdk's: `mode`, `aspectRatio`, `shape`, `minWidth`, `minHeight`, `maxZoom`,
`disabled`, `crop` or `defaultCrop` with `onCropChange` and `onCropCommit`, and `controller`. Arrows move the
selection (ten times as far with Shift), plus and minus zoom, and R turns the image.

`ImageCropperConfirm` reads this package's root: inside ui-sdk's own `ImageCropper` it throws. It says only what you
give it as children, like ui-sdk's Rotate and Flip.

## Confirm

`ImageCropperConfirm` bakes the crop with `bakeCroppedImage` and hands the file to `onCrop`:

- **The image as it shows.** A photo's EXIF orientation turns it, as the `<img>` shows it, before the crop is cut;
  then the crop's rotation and flips apply.
- **Its size.** The width is capped at `maxWidth` (2048 by default) at the crop's ratio, and never scaled up: serve
  larger screens through delivery, not the file.
- **Its format.** `outputFormat` is `webp` (the default), `png` or `jpeg`, with `quality` from 0 to 1 (0.82 by
  default). A browser that can't write WebP writes PNG, and the file's name and `type` say so. Nothing paints a
  background, so a transparent PNG stays transparent, and a circle keeps its corners clear (JPEG fills them black).
- **Too small.** The root's `minWidth` keeps the selection at least that many image pixels wide. An image narrower
  than that can't fill it, and confirming calls `onReject("too_small")` instead of scaling it up. An agent hears why;
  the button gets no `error` or `data-error`: telling the person is the page's.
- **Busy.** The button is disabled until the image loads. While it bakes, and while a Promise `onCrop` returns
  runs, like the upload's, it has `data-pending` and `aria-busy`, keeping focus, as a ui-sdk Button's action does. A
  second press then does nothing, so the same crop isn't uploaded twice.
- **Failed.** A confirm that fails, a bake the browser can't decode or an `onCrop` that throws or rejects, goes to
  `onError`, and the button has `data-error` until the next press or another image. Without `onError`, as with
  ui-sdk's own buttons, the error stays there, and in development the console says so. The button's `render` and
  children get it as `error` while it shows; an agent hears it until the next press, even when `onError` resets the
  picked file.
- **Another image.** Showing another image while it bakes drops that bake: neither `onCrop` nor `onError` hears of
  it, and the button can bake the new image right away. An agent that confirmed hears it done, though nothing was
  handed over.
- **Gone.** A bake still running when the button leaves the page, like a dialog closed meanwhile, is dropped the same
  way, and an agent waiting on it hears the button left.
- **Handed over.** Once `onCrop` has the file, the upload is the page's: another image or the button leaving doesn't
  stop it, and `onError` still hears it fail. Once another image shows, the button isn't busy for the old upload.
  Without `onError`, a failed upload the button no longer shows, for an image no longer shown or once it left the
  page, goes where the page hears uncaught errors on a press, and `confirm()` rejects.

`bakeCroppedImage(file, crop, options)`, from `@devultur/react` or `@devultur/primitives`, bakes a crop you got
elsewhere, like from `onCropCommit`.

## Style It

Import the default look once, in your global stylesheet:

```css
@import "@devultur/react/styles.css";
```

It takes the page's text color. The viewport is a stage of a set ratio, `--dvltr-crop-aspect-ratio` (4 / 3 for a box,
square for a frame), so it holds still as the image turns, and ui-sdk fits the image in it. `--dvltr-crop-max-height`
caps it (32rem by default), `--dvltr-crop-shade` dims the image outside the selection, and `--dvltr-crop-line` draws
the selection's edge, the grid and the handles. The cropper takes its column's width, so inside a box that shrinks to
its content, like `width: fit-content`, give it one.

In a box whose image isn't turned, the stage can fit the image instead. ui-sdk puts the image's ratio on the
viewport, so set it there:

```css
[data-slot="image-cropper-viewport"][data-mode="box"] {
  --dvltr-crop-aspect-ratio: var(--image-cropper-aspect-ratio);
}
```

That only shows on a stage narrow enough that its width sets its height, not `--dvltr-crop-max-height`, like on a
phone. A very wide image then makes a thin stage, so give the viewport a `min-height` too.

Then style the parts:

| Part | Selector | State |
| --- | --- | --- |
| Root | `[data-slot="image-cropper"]`, a group | `data-mode`, `data-shape`, `data-loading`, `data-error`, `data-dragging`, `data-disabled` |
| Viewport | `[data-slot="image-cropper-viewport"]`, `--image-cropper-aspect-ratio` once the image loads | the root's |
| Image | `[data-slot="image-cropper-image"]` | the root's |
| Selection | `[data-slot="image-cropper-selection"]`, a slider | the root's |
| Grid | `[data-slot="image-cropper-grid"]` | the root's |
| Handle | `[data-slot="image-cropper-handle"]` | `data-position` |
| Zoom | `[data-slot="image-cropper-zoom"]`, a range input | |
| Rotate, flip | `[data-slot="image-cropper-rotate"]`, `[data-slot="image-cropper-flip"]` | `data-direction` on flip |
| Confirm | `[data-slot="image-cropper-confirm"]` | `data-pending`, `data-error`, `data-disabled` |

Every part takes `className`, `style` and `render`, like ui-sdk's. The confirm is a native `<button>`: `render` can
make it your own button component, as long as that renders a `<button>`, not a link. Keep rendering that button while
it's pending: swapping in something else, like a spinner, counts as the button leaving, and drops the bake.

## Drive It From Outside

ui-sdk's controller (`createImageCropperController()`, passed as the root's `controller`) sets the crop from anywhere:
`getCrop()`, `setCrop(crop)`, `rotate()`, `flip()`, `getZoom()` and `setZoom(zoom)`.

`ImageCropperConfirm` goes anywhere inside the root, which is a `div`: to put it in a dialog's footer, wrap the
dialog's body and footer in the root. Its own `controller` (`createImageCropperConfirmController()`) confirms from
code, like a wizard's Next, while the button is on the page:

```tsx
const [save] = useState(() => createImageCropperConfirmController());

<ImageCropperConfirm controller={save} onCrop={upload}>Save cover</ImageCropperConfirm>

// Elsewhere:
const cover = await save.confirm();
```

`confirm()` returns the file once `onCrop` is done with it, or null when there's nothing to bake yet, it's already
confirming, it's disabled, the crop was turned down, the confirm failed and `onError` took it, or the cropper got
another image, or the button left the page, while it baked. Without `onError`, a failed confirm rejects it. Before the button is on the page, and
once it's gone, it returns undefined.

## Let an Agent Use It

With ui-sdk's agent bridge (`createAgent()` from `@devultur/react/agent`), `agent.snapshot()` lists the cropper, named
by its `aria-label`, with its `crop`, and the confirm button, named by its text, which offers `confirm` once there's a
crop. An agent can `setCrop`, `rotate`, `flip` and `setZoom` on the cropper, then `confirm`. The bridge waits for the
bake and for a Promise `onCrop` returns, as for ui-sdk's own pending work, and a failed or turned-down confirm fails
the step with its error. It stops waiting once another image shows, so an `onCrop` that shows the baked file before
its upload ends leaves the agent hearing the confirm done: change `src` once the upload ends, or close the cropper, for
it to hear how the upload went.

```ts
await agent.act({
  steps: [
    { ref: "c4", action: "setZoom", args: [2] },
    { ref: "c5", action: "confirm" },
  ],
});
```

## In Spanish

The cropper's parts speak English by default. Name them with `aria-label`, say what the selection and the handles
are with `aria-roledescription`, tell their size with `aria-valuetext`, built from the crop `onCropCommit` hands you
once the image loads and after each move, and name the buttons with their text:

```tsx
const [crop, setCrop] = useState<ImageCrop>();
// onCropCommit, not onCropChange: once per move, not per step of a drag.
const size = crop && `${crop.width} por ${crop.height} píxeles`;

<ImageCropper aria-label="Foto de portada" src={file} aspectRatio={16 / 9} onCropCommit={setCrop}>
  <ImageCropperViewport>
    <ImageCropperImage alt="Tu foto de portada" />
    <ImageCropperSelection
      aria-label="Recorte"
      aria-roledescription="área de recorte"
      aria-valuetext={crop && `${size}, en ${crop.x}, ${crop.y}`}
    />
    <ImageCropperHandle
      position="se"
      aria-label="Esquina inferior derecha"
      aria-roledescription="control de tamaño"
      aria-valuetext={size}
    />
  </ImageCropperViewport>
  <ImageCropperZoom aria-label="Zoom" />
  <ImageCropperRotate>Girar</ImageCropperRotate>
  <ImageCropperConfirm onCrop={upload}>Guardar portada</ImageCropperConfirm>
</ImageCropper>
```

Until the image loads, and wherever you leave `aria-valuetext` out, a screen reader hears ui-sdk's English ("800 by
450 pixels, at 80, 120").
