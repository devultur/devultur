---
"@devultur/self-host": patch
---

Fix images that stopped loading for everyone after one visitor left. A new size is now made even if whoever asked for it
leaves, because others may be waiting: for the master of a large original, or for their turn to encode when the bundler
keeps the codecs as separate files (`wrangler deploy` inlines them). The runtime gives that work 30 seconds, so nobody
waits longer than that for someone else's: Cloudflare Images makes their size.
