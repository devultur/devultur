---
"@devultur/self-host": minor
---

Limit the variants an image can have. Anyone who can load an image could generate a new variant for every size and
quality, without end. An original now keeps at most 300 (`IMAGE_TRANSFORMS_MAX_VARIANTS`): past them, a new
combination redirects to the original and the stored ones keep working. The new `authorizeImageTransform` plugin hook
decides on each variant before it's generated.
