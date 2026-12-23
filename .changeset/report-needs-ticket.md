---
"@devultur/self-host": patch
---

Refuse a transcode report (`POST /v1/webhooks/transcode`) that doesn't carry the signed ticket of its own job:
`401 job_ticket_invalid`. Before, `TRANSCODE_WEBHOOK_SECRET` alone was enough to end the job of any video, which also
deletes its original when the Worker doesn't keep originals. The transcode script has always sent the ticket, so jobs
already running finish normally. Only a runner that reports by itself, without the script, has to send its `JOB_TICKET`
variable in the `X-Devultur-Job` header. Changing `DELIVERY_SIGN_SECRET` invalidates the tickets of the jobs running then.

Plugins now get the job of every report in `getRouteResult(context).transcodeJob`. Before, only a completion had it, so a
plugin couldn't tell whose transcode had failed.
