# Extract native text from PDF bytes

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
columns has both columns on each line, so split it by the items' `x` first. Tables are not detected.

## Pages without text

`requiresOcr` means no native letters or digits were found. Blank pages also qualify, and a scanned
page with a digital footer can contain some native text. The extractor does not run OCR, classify
documents, store output or submit bytes to a service. For a separate OCR pass, check that a rendered
scan contains ink before recognition. Rendering is up to PDF.js itself, with its image decoders.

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
them with `maxBytes`, `maxPages`, `maxItems`, `maxCharacters` and `timeoutMs`, and cancel with an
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
| `limit_exceeded` | One of the size limits was reached. |
| `aborted` | The `signal` was aborted. |
| `timeout` | It took longer than `timeoutMs`. |
| `unavailable` | PDF.js is not installed or could not start. The document may be fine. |

Pass an authorized password through `password`. It is used for this call only. Never log it. The
input buffer is copied, so PDF.js never transfers yours.
