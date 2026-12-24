---
"@devultur/core": minor
"@devultur/self-host": minor
"@devultur/primitives": minor
"@devultur/convex": minor
---

Store an image optimized instead of the uploaded file. `uploadRules.image.optimize` (or `optimize` on one upload, or `upload.optimize` in the Convex config) takes `{ format: "webp" | "avif", maxWidth?, maxHeight?, quality? }`. The original is thrown away. SVG, GIF and animated images stay as they are, and so does a PNG or a JPEG that wouldn't get smaller. Images over 4 megapixels, AVIFs over about one and images in Display P3 need the Cloudflare Images binding (`IMAGES`).

`uploadFile` in `@devultur/core` returns the size of what was stored, and `uploadFileWithProgress` resolves to the Worker's answer (null for a pre-signed URL).

TypeScript: `uploadFileWithProgress` used to resolve to nothing. Code that declares its result as `Promise<void>` has to say `Promise<unknown>`, or await it.

A single upload whose client leaves once every byte is sent is stored anyway.
