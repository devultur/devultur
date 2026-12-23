---
"@devultur/core": minor
---

`extractPdfText` reads scans with your own OCR engine (`ocr`): it draws the pages without text and the images of the others, and puts the words on the same lines as native text. `pages` reads only some of a document's pages, and `reconstructPdfTable` arranges a page in columns. A page whose text is drawn sideways now gives its lines in reading order.
