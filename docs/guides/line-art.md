# Color a drawing by pieces

`@devultur/core/line-art` turns a photo of a page to color into its clean lines and the areas they enclose, so an app
can paint each one, suggest whole palettes and keep the colors that a person already likes.

It runs in the browser, in a web worker or in Node, with no dependencies and no service: the photo never leaves the
device. It works on **line art**, where dark lines on light paper close each area. It doesn't find objects in ordinary
photos.

## Read the photo

```ts
import { readLineArt } from "@devultur/core/line-art";

const bitmap = await createImageBitmap(file); // It already applies the photo's own rotation.
const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
const context = canvas.getContext("2d")!;
context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

let art = readLineArt(context.getImageData(0, 0, canvas.width, canvas.height));
```

Use a canvas of its own for this, not the one where you paint: the result has another size.

It evens out the light, removes what shows through from the other side of the paper, makes the page flat and finds the
pieces.

| Option | What it does |
| --- | --- |
| `turn` | Turns the photo clockwise first: 90, 180 or 270 degrees. A photo from above often comes on its side. |
| `corners` | The four corners of the drawing, in pixels of the image you pass and in any order. Without them, it looks for the frame that many pages have around the drawing. `null` reads the image as it is: use it for a scan or an exported drawing. |
| `size` | The longest side of the result, from 400 to 3000. 1600 by default. |
| `closeGaps` | Goes on with a line that stops just before the next one, as the edge of a table often does. True by default. |

It takes between one and two seconds on a laptop, so call it in a [web worker](#in-a-web-worker).

`art.corners` has the corners it used, on the image you passed. It's `null` when it found no frame: the drawing then
comes with the perspective of the photo, and whatever is around the page counts as pieces. Let the person mark the four
corners and read it again.

The result is plain data:

- `width`, `height` and `margin`: with corners, the drawing comes flat and with `margin` pixels of paper around it.
- `ink`: how dark the lines are at each pixel.
- `map`: the piece at each pixel. The pixels under a line belong to the nearest piece, so the color reaches it without a
  white border. 0 is outside the drawing.
- `pieces`: each one with its `id`, `area`, `center`, `radius` and `neighbors`.

It throws a `LineArtError` with a `code`:

| Code | Why |
| --- | --- |
| `no_lines` | It found no lines, or they close nothing. |
| `too_many_pieces` | More than 4,000: a texture and not a drawing. An ordinary photo usually gives no error, only a few odd pieces. |
| `invalid_corners` | There aren't four, or they don't make a page: two are the same or three are in line. |
| `invalid_image` | The pixels don't fit the size, or it's smaller than 16 pixels. |

### What makes a good photo

- **The whole page, with its four corners in the photo.** With part of the frame out of it, it finds no frame, or one
  with another shape. Let the person move the corners also when it found some.
- **From above, or almost, with the main camera.** From less than 50 degrees over the table it may not find the frame.
  The proportions come from the corners and that camera's lens. In a cropped photo they can be a bit off, and in one
  taken at an angle with the 0.5x lens, by 20% or more.
- **Even light.** A soft shadow is fine, and one that leaves less than half of the light with a sharp edge is taken for
  a line.
- **Dark lines on a page without color.** What is already painted in a light color, red or blue still counts as paper,
  but dark green or brown looks like ink. Lines in a bright color look like paper.
- **A frame with corners.** With very round ones, or without a frame, the person marks the corners.

## Pieces and elements

A pot is one thing to paint, but its handles are pieces of their own. An **element** is a list of pieces that take one
color:

```ts
import { elementAt, elementsOf, joinElements, splitPiece } from "@devultur/core/line-art";

let elements = elementsOf(art); // One for each piece.

// The person taps the pot and its two handles.
const tapped = points.map(({ x, y }) => elementAt(art, elements, x, y)?.id).filter((id) => id !== undefined);
elements = joinElements(elements, tapped);
```

When a line is too open to close by itself, two things come as one piece. Let the person draw the missing part of the
line, or a cut across the whole piece:

```ts
art = splitPiece(art, pieceId, path); // `path` is a list of points.
elements = elementsOf(art, elements); // Adds an element for the new piece.
```

The lines that are printed stay as the border, also when the person draws over them. If the path leaves nothing apart,
it returns the same `art`.

### Let a vision model group them

`numberPieces` draws the page with a number on each piece, and `groupingPrompt` has the instructions. Send both to any
model that reads images, from your backend, where its key is. With the [AI SDK](https://ai-sdk.dev):

```ts
// On the server.
const { text } = await generateText({
  model, // Any model that reads images.
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: prompt },
        { type: "image", image: numberedPng },
      ],
    },
  ],
});
```

```ts
// In the app.
import { groupingPrompt, numberPieces, readGroups } from "@devultur/core/line-art";

const numbered = numberPieces(art); // Pixels, like the ones of `paintLineArt`: draw them on a canvas and send its PNG.
const prompt = groupingPrompt(art, "Spanish"); // The language of the names.
elements = readGroups(art, text);
```

`readGroups` leaves out the numbers that don't exist or are repeated, and gives an element to each piece that the model
forgot. It throws a `TypeError` when the answer has no JSON or was cut off: ask again, or go on without groups. A model still makes mistakes, so keep the way to join and split by hand. This step sends the clean drawing to
the model's provider, not the photo.

## Paint

```ts
import { paintLineArt } from "@devultur/core/line-art";

const painted = paintLineArt(art, elements, { [pot.id]: "#d4bda5" });
canvas.width = painted.width;
canvas.height = painted.height;
context.putImageData(new ImageData(painted.data, painted.width), 0, 0);
```

An element without a color is white. It takes around 20 ms, so you can repaint on each tap.

## Suggest colors

`suggestColors` picks one of your inks for each element. Call it again for another variant, with `locked` for what the
person wants to keep:

```ts
import { suggestColors } from "@devultur/core/line-art";

const inks = [
  { id: "Y69", hex: "#d4bda5" },
  { id: "Y413", hex: "#c19c80" },
  // The markers that the person has.
];

const colors = suggestColors(art, elements, {
  inks,
  locked: { [pot.id]: "Y69" },
  harmony: "complementary",
  maxInks: 14,
});
const painted = paintLineArt(art, elements, colors);
colors[floor.id]?.id; // The marker of the floor.
```

Each color is one of the `inks` you passed, with everything you had in it. To lock what a variant gave, pass it back:
`locked: { [floor.id]: colors[floor.id] }`.

The hues start from the locked colors and follow the `harmony`: `analogous`, `complementary` (by default), `triadic` or
`split`. Large areas get light and quiet colors, small ones get stronger ones, and neighbors get colors that can be told
apart when the inks allow it.

An element with a `color`, like the ones a model gives to food or wood, stays near it. Pass `keepRealColors: false` for
a drawing with free colors.

The `hex` of a marker is only as good as its source: paper, light and layers change it. The best list comes from a
photo of the person's own swatches, taken in daylight.

## In a web worker

```ts
// line-art.worker.ts
import { readLineArt } from "@devultur/core/line-art";

self.onmessage = ({ data: { image, options } }) => {
  try {
    self.postMessage({ art: readLineArt(image, options) });
  } catch (error) {
    self.postMessage({ error: (error as { code?: string }).code ?? "failed" });
  }
};
```

```ts
const worker = new Worker(new URL("./line-art.worker.ts", import.meta.url), { type: "module" });
worker.onmessage = ({ data }) => (data.art ? show(data.art) : explain(data.error));
worker.postMessage({ image, options: { turn: 90 } });
```

`art` can be kept in IndexedDB as it is, so each page is read once.

## In a mobile app

It's plain TypeScript over pixels, so it runs wherever JavaScript does. In a web app or a web view (Capacitor, or a
[DOM component](https://docs.expo.dev/guides/dom-components/) of Expo) all of this works as it is.

In React Native itself, take the pixels from the photo with a library like
[Skia](https://shopify.github.io/react-native-skia/), and draw the result with it. Hermes has no JIT, so reading a page
takes around ten times longer there: a web view is the better place for that step, and `size: 1000` cuts it in half.
