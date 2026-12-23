---
"@devultur/self-host": minor
---

Limit the variants an image can have. Anyone who can load an image could generate a new variant for every size and
quality, without end. An original now keeps about 300: past them, a new combination redirects to the original and the
stored ones keep working. If your app asks for the exact size of each screen instead of a fixed set of widths, raise
`IMAGE_TRANSFORMS_MAX_VARIANTS` before upgrading. The new `authorizeImageTransform` plugin hook decides on each variant
before it's generated, for example to accept only the widths your pages use.
