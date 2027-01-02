# @devultur/server

## 1.18.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.1

## 1.18.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.18.0

## 1.17.3

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.3

## 1.17.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.2

## 1.17.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.17.1

## 1.17.0

### Patch Changes

- Updated dependencies [[`0f71a56`](https://github.com/devultur/devultur/commit/0f71a56c39031eb7954fa1274b8df420c5bba630)]:
  - @devultur/core@1.17.0

## 1.16.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.16.0

## 1.15.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.15.1

## 1.15.0

### Minor Changes

- [#146](https://github.com/devultur/devultur/pull/146) [`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59) Thanks [@demarchenac](https://github.com/demarchenac)! - Viewer tokens for one media. `issueToken(userId, { key })` and `POST /v1/token` with a `key` give a token that opens only that media: a video with its playlist, segments, HLS key, poster, storyboard and captions, an image with its transforms, or one `asset/` file. A public media needs no token, so its key gets `400 invalid_key`. In Convex, the exposed `issueViewerToken` takes `key` too, so your guard decides on that file and `tokenArgs={{ key }}` works; the component's own also takes `expiresIn`, for your server only.

  Update the Worker first: one from before this version ignores `key`, and `issueToken` then throws `token_key_unsupported` instead of returning a token that opens everything.

  Plugins: `issueCredential` gets the media in `path` for a viewer token too. A `res` claim still limits the token, whatever `key` the request asks for, and it can name one exact path by ending in `$`. A plugin that reads `res` itself uses the new `resourceCovers`, the rule the delivery gate follows.

### Patch Changes

- Updated dependencies [[`d6a33a8`](https://github.com/devultur/devultur/commit/d6a33a8b426af26934e495f55053cdc31dd72c59)]:
  - @devultur/core@1.15.0

## 1.14.1

### Patch Changes

- Updated dependencies [[`b1600a4`](https://github.com/devultur/devultur/commit/b1600a4ba6e6d2c4a336fa98129cfc0f54093ca2)]:
  - @devultur/core@1.14.1

## 1.14.0

### Patch Changes

- Updated dependencies [[`ca5f566`](https://github.com/devultur/devultur/commit/ca5f566c31cc0357e329dcc45f62f2e9428eeba1), [`ca9e8e7`](https://github.com/devultur/devultur/commit/ca9e8e756b0d400f80c16be6b1ef963b8fc5a26f)]:
  - @devultur/core@1.14.0

## 1.13.0

### Minor Changes

- [#137](https://github.com/devultur/devultur/pull/137) [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51) Thanks [@demarchenac](https://github.com/demarchenac)! - Make sure that a file is encrypted at rest. `requireEncryption` on `uploadAsset`, `uploadLargeFile`, `uploadFile`, `createUploadUrl` and `uploads.createToken` refuses the upload with `412 encryption_required`, before any byte is sent, when the file wouldn't be encrypted. `files.head(key)` now says whether the stored file is `encrypted`. Code that builds a `FileHead` itself, such as a typed mock, needs the new field.

### Patch Changes

- Updated dependencies [[`3bd33ea`](https://github.com/devultur/devultur/commit/3bd33ea4bf04e9c79781ebd413c48ebedd4b99e0), [`f98a3b2`](https://github.com/devultur/devultur/commit/f98a3b2b3604f912cb9ba14199b1ba37bc333f51)]:
  - @devultur/core@1.13.0

## 1.12.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.12.1

## 1.12.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.12.0

## 1.11.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.11.2

## 1.11.1

### Patch Changes

- Updated dependencies [[`0818749`](https://github.com/devultur/devultur/commit/08187497d641e8e9e390ceddda3e2f623fa7912f)]:
  - @devultur/core@1.11.1

## 1.11.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.11.0

## 1.10.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.10.1

## 1.10.0

### Patch Changes

- Updated dependencies [[`f839cd2`](https://github.com/devultur/devultur/commit/f839cd2522d691e87b1c3b25513e31b7a594b2ae)]:
  - @devultur/core@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [[`e643662`](https://github.com/devultur/devultur/commit/e643662b35b0fe5064f18dd60a8967f348b03b23)]:
  - @devultur/core@1.9.0

## 1.8.1

### Patch Changes

- Updated dependencies [[`aac0438`](https://github.com/devultur/devultur/commit/aac0438c84f90f20bbb579af5824d13e2548cec2)]:
  - @devultur/core@1.8.1

## 1.8.0

### Patch Changes

- Updated dependencies [[`21ad38d`](https://github.com/devultur/devultur/commit/21ad38da3bad77014abf0e7a8b690746743a7a66)]:
  - @devultur/core@1.8.0

## 1.7.0

### Patch Changes

- [#76](https://github.com/devultur/devultur/pull/76) [`cb56fed`](https://github.com/devultur/devultur/commit/cb56fed749e93293610e2129c9de63ce949a1b16) Thanks [@demarchenac](https://github.com/demarchenac)! - `uploadLargeFile` uploads files over 4 GiB whole. `fs.openAsBlob` reports their size modulo 4 GiB (Node 20 to 26), so a 4.5 GB file went up as 217 MB and the upload still succeeded, with the full file's sha256 declared. Past 4 GiB each part is now read from disk at its offset.

- Updated dependencies [[`0ac0b0c`](https://github.com/devultur/devultur/commit/0ac0b0c13bb07848392f5494fbb6b5af2f710960)]:
  - @devultur/core@1.7.0

## 1.6.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.6.1

## 1.6.0

### Patch Changes

- Updated dependencies [[`c8bc99d`](https://github.com/devultur/devultur/commit/c8bc99dbbd4e904ed6735ef26de668d7eb239501)]:
  - @devultur/core@1.6.0

## 1.5.2

### Patch Changes

- Updated dependencies [[`f12aef1`](https://github.com/devultur/devultur/commit/f12aef1e5f998560f0c9f54f21b44e9d728add51)]:
  - @devultur/core@1.5.2

## 1.5.1

### Patch Changes

- Updated dependencies [[`34a247d`](https://github.com/devultur/devultur/commit/34a247da4d7c6c33fa82ca13ac16946c70f169d2)]:
  - @devultur/core@1.5.1

## 1.5.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.5.0

## 1.4.3

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.4.3

## 1.4.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.4.2

## 1.4.1

### Patch Changes

- Updated dependencies [[`0fb3251`](https://github.com/devultur/devultur/commit/0fb3251b16689ee3558b793b7d4bb2dfb64bc051)]:
  - @devultur/core@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [[`d4caa15`](https://github.com/devultur/devultur/commit/d4caa159ef2f45defc75a3f3e93f7ef4e18c225f)]:
  - @devultur/core@1.4.0

## 1.3.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.2

## 1.3.1

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.1

## 1.3.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.3.0

## 1.2.0

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.2.0

## 1.1.0

### Minor Changes

- [#20](https://github.com/devultur/devultur/pull/20) [`4bb7223`](https://github.com/devultur/devultur/commit/4bb722383ee58ecd123db448fc487638c46f3e21) Thanks [@demarchenac](https://github.com/demarchenac)! - Typed object lock client.

  - `createWorkerClient(...).lock` has `get`, `set`, `hold`, `release`, and `holdAll` / `releaseAll`, async iterators that follow the cursor or split a long key list into pages.
  - `createUploadUrl`, `uploadFile`, `uploads.uploadAsset` and `uploads.createToken` accept `lock` / `hold`.
  - The router refuses a lock in direct-storage mode, since a presigned PUT can't enforce one.
  - Refusals surface as `DevulturApiError` with `code` and `details`.
  - The types are re-exported from `@devultur/server`.
  - `@devultur/convex` adds `lock` / `hold` to the component's `createUploadUrl`, plus server-only component actions `lock.getLock`, `lock.setLock`, `lock.setHold` and `lock.releaseHold` (keys only).
  - The `Devultur` class gains `createUploadUrl`, `getLock`, `setLock`, `setHold` and `releaseHold`, and `exposeApi` takes a config-level `upload.lock`.

  **Behavior change in `@devultur/convex`:** when the Worker refuses a request, every component action now throws a `ConvexError` with `data: { code, message, status, details? }`. Before, it threw a plain `Error`. Apps can read `error.data.code` (for example `retention_active` or `lock_conflict`) across the component boundary, or use the new `isDevulturError` / `devulturErrorOf` helpers. Code that matched on `error.message` should switch to `data.code`.

- [#14](https://github.com/devultur/devultur/pull/14) [`240b366`](https://github.com/devultur/devultur/commit/240b366d7b5134bca0927d7b7a4d885ad088d879) Thanks [@demarchenac](https://github.com/demarchenac)! - Add object lock types and rules: `Retention` (`governance` or `compliance`, a fixed `until` or a `period`, and `derivatives`) and `hold`, resolved with `resolveLock` (resource override, then app default, then off) and validated with `validateLock`. Pure helpers `effectiveUntil`, `isLocked` and `canChange` implement the expiry and change rules. `DevulturApiError` gains `details` with the response body's extra fields, such as the `key`, `mode`, `until` and `hold` of a `409 retention_active`. The Worker doesn't enforce locks yet.

### Patch Changes

- Updated dependencies [[`7c3f197`](https://github.com/devultur/devultur/commit/7c3f197f67b8f8254b2376c7f7f8b6fac3659dc8), [`4bb7223`](https://github.com/devultur/devultur/commit/4bb722383ee58ecd123db448fc487638c46f3e21), [`240b366`](https://github.com/devultur/devultur/commit/240b366d7b5134bca0927d7b7a4d885ad088d879), [`def83a3`](https://github.com/devultur/devultur/commit/def83a364ad03b1397805d6488af33bbf7a93252), [`54796f4`](https://github.com/devultur/devultur/commit/54796f4bf7f18ee7d510928552c7357649523f32)]:
  - @devultur/core@1.1.0

## 1.0.3

### Patch Changes

- Updated dependencies [[`1f6cc5a`](https://github.com/devultur/devultur/commit/1f6cc5a6982aed728b1e8c1b1d8299e7bf7e6252)]:
  - @devultur/core@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies []:
  - @devultur/core@1.0.2

## 1.0.1

### Patch Changes

- [#1](https://github.com/devultur/devultur/pull/1) [`7c049c2`](https://github.com/devultur/devultur/commit/7c049c2b7613c2f7b01b92692e43c1150e025d11) Thanks [@demarchenac](https://github.com/demarchenac)! - Add a package description and keywords so the packages show up in npm search with a summary

- Updated dependencies [[`7c049c2`](https://github.com/devultur/devultur/commit/7c049c2b7613c2f7b01b92692e43c1150e025d11)]:
  - @devultur/core@1.0.1
