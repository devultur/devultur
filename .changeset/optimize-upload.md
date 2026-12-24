---
"@devultur/core": minor
"@devultur/self-host": minor
"@devultur/primitives": minor
"@devultur/convex": minor
---

Store an image optimized instead of the uploaded file. `uploadRules.image.optimize` (or `optimize` on one upload, or `upload.optimize` in the Convex config) takes `{ format: "webp" | "avif", maxWidth?, maxHeight?, quality? }`. The original is thrown away. SVG, GIF and animated images stay as they are. An image over 4 megapixels needs the Cloudflare Images binding (`IMAGES`).

`uploadFile` in `@devultur/core` returns the size of what was stored, and `uploadFileWithProgress` resolves to the Worker's answer (null for a pre-signed URL).
