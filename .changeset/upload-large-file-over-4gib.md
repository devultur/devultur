---
"@devultur/server": patch
---

`uploadLargeFile` uploads files over 4 GiB whole. `fs.openAsBlob` reports their size modulo 4 GiB (Node 20 to 26), so a 4.5 GB file went up as 217 MB and the upload still succeeded, with the full file's sha256 declared. Past 4 GiB each part is now read from disk at its offset.
