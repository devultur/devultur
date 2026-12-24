---
"@devultur/convex": minor
---

`<Preview>` and `<PdfThumbnail>` draw scanned PDFs that used to show as blank pages. `loadPdfjs` now finds pdf.js's image decoders (JBIG2, CCITT and JPEG 2000), and `PdfPreviewProvider` takes a `wasmUrl` for when your bundler can't resolve them, as in `vite dev`. When a decoder can't be loaded, the document renders its `fallback` with `render_failed` instead of a blank page.
