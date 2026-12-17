---
"@devultur/primitives": minor
"@devultur/react": minor
"@devultur/convex": minor
---

An upload zone as parts: `@devultur/react/upload-zone` (`UploadZone`, `UploadZoneDropzone`, `UploadZoneTrigger`,
`UploadZoneList`, `UploadZoneItem`, `UploadZoneItemProgress`, `UploadZoneItemCancel`, `UploadZoneItemRetry`,
`UploadZoneItemRemove`)
on the new `uploadZone` primitive. ui-sdk's file input takes the files (picker, drops, pastes, `accept`, size and count
checks, announcements); the zone uploads them a few at a time with `getUploadUrl`, shows each one's progress, and
cancels, retries with a fresh URL, or removes one. An agent sees every upload and can cancel, retry or remove it.
`@devultur/convex/locales/es` and `es-formal` export Spanish `uploadZoneLabels` and `transcriptLabels`. The
all-in-one `UploadZone` is unchanged.
