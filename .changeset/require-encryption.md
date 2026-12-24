---
"@devultur/core": minor
"@devultur/server": minor
"@devultur/self-host": minor
"@devultur/convex": minor
---

Make sure that a file is encrypted at rest. `requireEncryption` on `uploadAsset`, `uploadLargeFile`, `uploadFile`, `createUploadUrl` and `uploads.createToken` refuses the upload with `412 encryption_required`, before any byte is sent, when the file wouldn't be encrypted. `files.head(key)` now says whether the stored file is `encrypted`. Code that builds a `FileHead` itself, such as a typed mock, needs the new field.
