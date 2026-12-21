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

The returned page numbers start at 1. Positions are in points from the top left after applying the
page rotation. Each line follows PDF.js text order and line breaks. Each item retains its text,
direction and approximate layout box. A layout box can include whitespace. Multi-column layouts
may require a separate reading-order or table pass.

`requiresOcr` means no native letters or digits were found. Blank pages also qualify, and a scanned
page with a digital footer can contain some native text. The extractor does not run OCR, classify
documents, store output or submit bytes to a service. For a separate OCR pass, configure PDF.js with
the matching decoder assets (including the WebAssembly files) and check that a rendered scan contains
ink before recognition.

In browsers configure `GlobalWorkerOptions.workerSrc` on the same PDF.js legacy module with the
matching worker bundle. Only use trusted local asset locations for `wasmUrl` (include the trailing
slash). Pass an authorized password through `password` for this call only and never log it.
The input buffer is copied before PDF.js can transfer it.

The defaults are 32 MiB, 100 pages, 100,000 text items, 2,000,000 characters and 30 seconds.
Tune them with `maxBytes`, `maxPages`, `maxItems`, `maxCharacters` and `timeoutMs`. Supply an
`AbortSignal` as `signal` for cancellation. Timeout and cancellation are cooperative. Run untrusted
PDFs in an isolated process with separate memory and CPU limits. An extraction failure rejects the
whole request. Handle `PdfExtractionError.code` as `password_required`, `incorrect_password`,
`invalid_pdf`, `limit_exceeded`, `aborted` or `timeout`. Invalid limits throw `RangeError`.
