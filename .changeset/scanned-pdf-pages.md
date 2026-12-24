---
"@devultur/convex": minor
---

`<Preview>` and `<PdfThumbnail>` draw scanned PDFs that used to show as blank pages. `loadPdfjs` now finds pdf.js's image decoders (JBIG2, CCITT and JPEG 2000), and `PdfPreviewProvider` takes a `wasmUrl` for when your bundler can't resolve them, as in `vite dev`. When a page needs a decoder that can't be loaded, the whole document renders its `fallback` with `render_failed` instead of a blank page.

If you pass a pdf.js loader of your own instead of `loadPdfjs`, set `wasmUrl` when you upgrade. Without it, a document with one of these images, even a small logo on a page of text, now shows its `fallback`.
