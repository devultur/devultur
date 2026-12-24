# Extract text from PDF bytes

Install `pdfjs-dist` (6.4.299 or a compatible 6.x release) alongside `@devultur/core`. The documents
entry loads PDF.js on demand. Your application obtains the bytes through its normal access checks.

```ts
import { extractPdfText } from "@devultur/core/documents";

const document = await extractPdfText(bytes, { maxPages: 50, timeoutMs: 15_000 });
for (const page of document.pages) {
  if (page.requiresOcr) continue;
  for (const line of page.lines) {
    // Match a selection against line.items using page-relative coordinates.
    indexLine(page.number, line);
  }
}
```

## Lines and items

Page numbers start at 1. Boxes are in points from the top left of the page as it is displayed, with
its rotation applied.

A line is one visual row, from top to bottom of the page, whatever order the PDF drew it in. A bank
movement's date, description and amount are one line even when they are three columns apart.

Its `text` is a best reading of the row. Two items join into one word only when they touch, on one
baseline and at one size, and any others get a space, so an amount stays apart from its footnote's
number (`123.45 1`) and from the next amount. In exchange, a word drawn in unusual pieces can come
out with a space inside. When a value matters, as an amount does, check it against `items`, which
keep what the PDF drew and where. Text at different angles is never on one line.

An item is a piece of text drawn in one go, with its own text, direction and box (`ltr`, `rtl`, or
`ttb` for vertical writing). To read a column, select items by their boxes. A page of prose in two
columns has both columns on each line, so split it by the items' `x` first.

To read some pages of a long document, pass their numbers in `pages`. `pageCount` is still the
document's, and `maxPages` applies to the pages read.

## Pages without text

`requiresOcr` means no letters or digits were found. Blank pages also qualify, and a scanned page
with a digital footer can contain some native text. With `ocr`, it can also mean that an image of the
page is damaged and may have had more to read. The extractor does not classify documents, store
output or submit bytes to a service.

## OCR

Pass your own engine in `ocr` to read scans. The extractor draws the page, asks it for the words,
and puts them on the same lines as native text:

```ts
const { pages } = await extractPdfText(bytes, {
  readWasm: (filename) => readFile(join(pdfjs, "wasm", filename)), // `pdfjs` as in "CMaps" below
  ocr: async ({ page, grayscale, width, height, signal }) => {
    const words = await yourEngine.read(grayscale, width, height, { signal });
    return words.map(({ text, x, y, width, height, score }) => ({ text, x, y, width, height, confidence: score }));
  },
});
```

- **What it reads.** A page without native letters is read whole, unless it is blank. On other pages
  only the images are read, and native text over them is covered first, so nothing comes out twice.
  Images that add up to less than 3% of the page, like a logo, are skipped. A watermark drawn at an
  angle, or a stamp much larger than the page's text, is not covered, to keep the scan under it, so
  the engine may read some of it.
- **What your engine gets.** One byte per pixel, row by row, with white as 255. It is also the body
  of a binary PGM (`P5`) file. Pages are drawn at 240 dpi, or less sharply when they exceed
  `maxPixelsPerPage` (12 million by default). `signal` aborts as soon as the extraction stops.
- **What it returns.** Each word with its box in pixels of that image, and optionally its
  `confidence` from 0 to 1. If the sheet was scanned turned, add `rotation`: how many degrees
  clockwise (90, 180 or 270) make the word upright. Boxes stay on the page as it came, and lines
  follow the way it reads. A few degrees of tilt need nothing from you. A word that could belong to
  two rows gets a line of its own.
- **What you get.** Items with `source: "ocr"` and their `confidence`, and `ocrApplied` on the page.

Drawing in Node.js needs `@napi-rs/canvas`, which `pdfjs-dist` installs as an optional dependency.
In a browser, call it from the page and not from a Web Worker. Cloudflare Workers have no canvas, so
run OCR elsewhere. `readWasm` gives PDF.js its decoders. It is required with `ocr`, even for digital
documents, because without them many scans are drawn blank. It is served like `readCMap`.

OCR gets characters wrong with high confidence, above all the separators of an amount
(`3.894.325,16` read as `3.894,325,16`). Check amounts against a total or a balance before using them,
and have a person review what does not add up.

[`examples/document-ocr`](https://github.com/devultur/devultur/tree/main/examples/document-ocr) runs
Tesseract and PaddleOCR locally and compares them on synthetic statements.

## Tables

`reconstructPdfTable(page)` arranges a page's lines in columns, for native text and OCR alike. It
finds them by the space most rows leave empty:

```ts
const table = reconstructPdfTable(page, { region: { x: 0, y: 120, width: page.width, height: 600 } });
for (const [date, description, debit, credit] of table?.rows ?? []) {
  // Each cell is null or { text, items, x, y, width, height }.
}
```

- An empty cell is `null`, and a column few rows use stays apart, so a credit does not become a debit.
  Two amounts that nearly touch stay in two cells, unless less than a tenth of an em is between them:
  the PDF then gives them as one text.
- Text goes to the column where it starts and numbers to the one that has most of them, so a long
  description stays whole. PDFs often give a description and the amount after it as one text: each
  cell gets its part, with a box worked out from the letters.
- What can be read in two ways stays whole in one cell, so check for text where you expect an amount.
  `cuota 12 500,00` is one, unless the page's amounts mark their thousands (`1.250,00`). So are
  `1.250,00 - 9.000,00` as one text, and a whole number after a description (`Factura 1250`).
- A PDF gives as one text what it draws less than 0.6 ems apart. With spaces between thousands, a quantity that near its
  price is read as part of it: `15` and `495 614,57` come as `15 495 614,57`. `dividers` don't part a number either.
  In a stretched or very wide monospaced font it's the other way around: when no number has a mark and the rest of the
  page is in another font, `1 250 000` may come as three cells.
- OCR loses marks and spaces, so `12.500,00` may come as `12 500,00`, and `1 147 216,37` as
  `1147 216,37`. They are never parted: take the spaces out of an amount before reading it. The other
  side is that a quantity and a price a single space apart come as one.
- A lone `-` beside an amount is its minus sign or an empty cell, depending on how far it is and whether it moves with
  the amounts. A page with few rows may not settle it: then it stays in a cell of its own, or whole with the amounts
  beside it. Check for a `-` before or after an amount if your documents have signs apart ("- 12.50", "12.50 -").
  A column of nothing but dashes, right after an amount, looks like its sign.
- Columns less than 0.6 ems apart are the least certain, for the PDF itself gives them as one text. When a document has
  balances or totals, check that they add up before trusting its amounts.
- Two columns of text closer than its height, like a date and what follows, may share a cell. So may
  two headers when the limit under them falls inside a word.
- Text from a scan up to five degrees askew is put level, around the center of the page, before finding
  the columns. Cells keep the boxes they have on the page, but `region` and `dividers` apply to the
  level text. The PDF's own text stays where it is.
- There is one table per call. Pass a `region` to leave out titles and totals, or to read each of
  several tables. On a page in Courier or another font with one width, long numbers in a second font above a short table
  (an account, a phone) can split amounts like `559 687,79` in two cells: a `region` that starts below them avoids it.
- If you know the format, pass its `dividers`, in points from the left. They are safer than finding
  the columns on a page with two or three rows, where a column nobody used cannot be seen.
- It returns `null` when there are no columns. A description that goes on below is a row of its own,
  with `null` in the rest. Merged cells and pages scanned sideways are not supported.

What each column means, and which rows are movements, is up to your application.

## Where it runs

It works in Node.js, browsers and Cloudflare Workers, bundled or not, without configuration. PDF.js
then reads in the same thread, and the extractor gives the rest of the app a turn at least once per
page. To keep a browser's main thread free, give PDF.js its worker before the first extraction:

```ts
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerSrc from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"; // Vite

GlobalWorkerOptions.workerSrc = workerSrc;
```

Each extraction starts a worker and stops it at the end. To keep one for all of them, set
`GlobalWorkerOptions.workerPort` to a `Worker` of your own. The extractor never stops that one.

## CMaps

Some fonts, mostly Chinese, Japanese and Korean, need a CMap file that ships in `pdfjs-dist/cmaps/`.
Without it their text can't be read. The extraction then fails with `cmap_missing` instead of
returning a document with text missing. Pass `readCMap` to provide the files. It must return the whole
file or reject:

```ts
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const pdfjs = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
await extractPdfText(bytes, { readCMap: (filename) => readFile(join(pdfjs, "cmaps", filename)) });
```

In a browser or a Worker, serve that folder with your own assets and fetch from it:

```ts
const readCMap = async (filename: string) => {
  const response = await fetch(new URL(`/cmaps/${filename}`, assetsOrigin));
  if (!response.ok) throw new Error("CMap not found");
  return new Uint8Array(await response.arrayBuffer());
};
```

## Limits and failures

The defaults are 32 MiB, 100 pages, 100,000 text items, 2,000,000 characters and 30 seconds. Tune
them with `maxBytes`, `maxPages`, `maxItems`, `maxCharacters` and `timeoutMs` (allow for your engine's
time when you pass `ocr`), and cancel with an
`AbortSignal` in `signal`. Invalid limits throw `RangeError`.

The time limit and the signal act between steps, so a single costly page can overrun them. Run
untrusted PDFs in an isolated process with its own memory and CPU limits.

A failure rejects the whole request with a `PdfExtractionError`. Its message never includes the
document's text or password. Its `code` is one of:

| Code | Meaning |
|---|---|
| `password_required` | The document is protected and no `password` was given. |
| `incorrect_password` | The `password` does not open it. |
| `invalid_pdf` | The bytes are not a readable PDF. |
| `cmap_missing` | A font needs a CMap that `readCMap` did not provide, or what it returned is not one. |
| `decoder_missing` | `ocr` needs image decoders that `readWasm` did not provide, or what it returned are not them. |
| `ocr_failed` | Your engine rejected, or returned words without a valid text, box, confidence or rotation. |
| `limit_exceeded` | One of the size limits was reached. |
| `aborted` | The `signal` was aborted. |
| `timeout` | It took longer than `timeoutMs`. |
| `unavailable` | PDF.js is not installed or could not start, or there is no canvas to draw a page for `ocr`. The document may be fine. |

Pass an authorized password through `password`. It is used for this call only. Never log it. The
input buffer is copied, so PDF.js never transfers yours.
