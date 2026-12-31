# Media webhooks

The media Worker tells your backend when stored media changes outside your own calls: a file deleted, a video's
original deleted after its transcode, a lock or hold changed, a file replaced. Keep your media records in step with
these events instead of finding dangling references later.

Events are signed with [Standard Webhooks](https://www.standardwebhooks.com), so any of its libraries can verify
them, and so can `verifyWebhookSignature` from `@devultur/core`.

## Events

Every event has the same envelope:

```json
{
  "id": "evt_6f1c0b0e-3c9a-4a43-9a43-2b9b8f0f6a51",
  "type": "media.deleted",
  "occurredAt": "2026-11-03T14:05:09.120Z",
  "apiVersion": 1,
  "data": { "...": "..." }
}
```

### `media.deleted`

```json
{
  "key": "private/video/0b6c…",
  "mediaId": "0b6c…",
  "kind": "video",
  "visibility": "private",
  "reason": "api"
}
```

| Field | Meaning |
| --- | --- |
| `key` | What was deleted: the object's key, or a video's folder (`{visibility}/video/{id}`). A whole video is one event. |
| `mediaId` | The media id (`DevulturMedia.id`). For a file under `asset/`, its key. |
| `kind` | `image`, `video`, `file` or `asset`. |
| `reason` | `api` (`DELETE /v1/media/…`, with an API key) or `grant` (a download grant's `DELETE /v1/grant/file`, by whoever holds the grant). From your Worker's own code (a prefix delete), the reason it passes: `prefix` (the default), `purge` (a teardown) or `expired` (a sweeper of expired files). |
| `grantId` | Present only when `reason` is `grant`: the public id (`dgr_…`) of the grant that deleted the file, never its secret. The file's other grants are revoked by the same delete. |
| `retainedCount` | Present when part of the media was kept because it's locked. |

A delete that a lock refuses, or that found nothing, sends nothing. Deleting one output of a video (a playlist, a
caption) is no event; deleting its original by key is a `media.changed` with `original-deleted`.

### `media.changed`

```json
{
  "key": "public/image/9a1e…/photo.jpg",
  "mediaId": "9a1e…",
  "changes": ["hold"],
  "lock": { "hold": true },
  "etag": "a3f9…"
}
```

| `changes` entry | When |
| --- | --- |
| `lock` | `PUT /v1/lock/:key` changed the retention. `lock` is the lock after it. |
| `hold` | `POST /v1/lock/hold` set or released a hold, one event per object it changed. `lock` is the lock after it. |
| `replaced` | An upload overwrote an original (an image, a file, an asset, a video's original). `etag` is the new object's. A transcode's outputs never count. |
| `original-deleted` | A video's original was deleted (after its transcode with `transcode.deleteOriginalOnSuccess`, or by key). Its outputs stay. `etag` is the deleted original's. |

Metadata and visibility changes aren't events.

### Download events

A download link carries a file to somebody who may have no account in your app. These events say what happened to it:
when it was used, whether the file went out whole, and when it was turned down. List them in `events` to get them.

```json
{
  "key": "private/file/7c2e…/statement.pdf",
  "mediaId": "7c2e…",
  "kind": "file",
  "visibility": "private",
  "link": { "id": "q3Vt…", "maxUses": 1, "metadata": { "orderId": "42" } },
  "use": 1,
  "size": 482113,
  "isComplete": true,
  "bytesSent": 482113
}
```

| Event | When | Its own fields |
| --- | --- | --- |
| `download.started` | The link was used and the file started to go out. | `use` (which use of the link, from 1), `size` (of the whole file), `range` (`{ start, end }`, when only a part was asked for) |
| `download.finished` | That answer ended. Same `link.id` and `use` as its start. | The same, plus `isComplete` and `bytesSent` |
| `download.rejected` | Somebody opened the link and got no file. | `reason`: `link_used`, `link_expired`, `file_deleted`, `file_expired` or `not_served` |

- **Who the link was for** is what you wrote in its `metadata` when you created it: `createDownloadLink(key, {
  metadata: { orderId: "42" } })`, up to 1 KB, with ASCII keys that don't start with `$` or `_`. It isn't proof of who
  opened it: anybody with the URL can. Whoever opens the link never sees the metadata. A link issued by a download grant
  also has the grant's `grantId`.
- **`link.id` opens the file** while the link has uses left: it's the last part of its URL. Don't log it, or show it to
  somebody who shouldn't have the file.
- **`isComplete`** means that every byte of that answer left the Worker. The answer may be a part of the file: the whole
  file went out in one go when `bytesSent === size`. It isn't proof that it arrived: a small file fits in the network's
  buffers, and counts as sent even if the client left.
- **`false`**: the client closed the connection first. `bytesSent` is then what the Worker had handed over, which can be
  some megabytes ahead of what arrived. Over 512 MiB it's missing, because bytes aren't counted one by one (an encrypted
  file is always counted).
- **A resumed download** is several uses, each with its `range`. Pair a `download.finished` with its start by `link.id`
  and `use`, not by the file: two people can download it at once, and events arrive unordered. One whose start has no
  end is one the Worker couldn't finish reporting.
- **`link_used` and `link_expired`** come once per link, however many times it's opened. An expired link is forgotten
  soon after, so most late visits send nothing. A refusal of your own `beforeLinkRedeem` hook sends nothing either.
- **Which links report**: a link reports to the webhook of the request that created it, and only if that webhook took
  these events then. A link to a key outside the Worker's own layout (`{visibility}/{kind}/{id}/…`) never does.

Counting the bytes takes some milliseconds of CPU per megabyte, only in links that report. On the Workers Free plan
(10 ms per request) that can cut the download of a file of a few megabytes: don't list these events there.

### Transcode and captions events

List their types in `events` (for example `transcode.complete`, `captions.failed`) and they come to the same
endpoint, in the same envelope, with `data` set to the event a job's `callbackUrl` receives. They are sent in addition
to the `callbackUrl`, not instead of it. The `callbackUrl` gets them signed with the same secret (see
[Receiving the webhook](video-processing.md#receiving-the-webhook)).

### `webhook.test`

Sent only when you test the endpoint (see [Testing an endpoint](#testing-an-endpoint)), whatever `events` lists. Its
`data` is empty (`{}`). Verify it like any other event, answer `2xx` and apply nothing: `handleWebhook` ignores it, and
so does the Convex component.

## Delivery guarantees

Delivery is at least once and unordered. A receiver:

- deduplicates by `id`: a retry sends the same event again with the same `id`;
- applies an event only when its `occurredAt` is newer than the last event it applied to that media (`isNewerEvent`
  from `@devultur/core`), and treats a different `etag` as another version of the object;
- treats `media.deleted` as final, unless a later `media.changed` with `replaced` arrives (the key was written
  again).

Answer `2xx` quickly and do the work afterwards. Any other answer, a timeout (15 seconds) or a redirect counts as a
failure.

## Verifying a webhook

Each request carries three headers:

| Header | Value |
| --- | --- |
| `webhook-id` | The event's `id`. |
| `webhook-timestamp` | Unix seconds when this attempt was signed. |
| `webhook-signature` | `v1,<base64 HMAC-SHA256 of "{id}.{timestamp}.{body}">`, several space-separated during a rotation. |

Verify against the raw body, before parsing it:

```typescript
import { verifyWebhookSignature } from "@devultur/core";

export async function POST(request: Request) {
  const body = await request.text();
  const verification = await verifyWebhookSignature({
    payload: body,
    headers: request.headers,
    secret: process.env.MEDIA_WEBHOOK_SECRET!,
  });
  if (!verification.ok) return new Response("Unauthorized", { status: 401 });
  const event = JSON.parse(body);
  // Deduplicate by event.id, then apply it.
  return new Response(null, { status: 204 });
}
```

`verifyWebhookSignature` refuses a timestamp more than five minutes from the receiver's clock (`toleranceSeconds`
changes it) and compares signatures in constant time. With `@devultur/server`, `router.verifyWebhook(body, {
signingSecret, headers })` does the same and returns the event (`router.handleWebhook` stays bearer-only, as before).

The secret is either `whsec_` followed by base64 (the Standard Webhooks format; the key is the decoded bytes) or any
other string (the key is its UTF-8 bytes). Generate one with:

```bash
echo "whsec_$(openssl rand -base64 32)"
```

### Rotating the secret

1. Give the receiver both secrets (`secret: [oldSecret, newSecret]`).
2. Give the Worker both (`MEDIA_WEBHOOK_SECRET="<old> <new>"`, or `secret: [old, new]` in `config.webhooks`): each
   request is signed with both.
3. Remove the old secret from the Worker, then from the receiver.

### With the Convex component

The component's `/webhook` route takes them with `DEVULTUR_WEBHOOK_SECRET` set: it removes the record of deleted
media and patches the lock of changed media, applying each event once and in order. `registerDevulturWebhook` puts
the same on a route of your app and then runs your own mutations, to clean up the references your tables keep or to
record downloads; and
`devultur.missingKeys(ctx, ids)` finds the ones already dangling. See
[Media lifecycle webhooks](../../packages/convex/README.md#media-lifecycle-webhooks).

## Configuring the Worker

Set the endpoint and its secret as variables:

```bash
wrangler secret put MEDIA_WEBHOOK_SECRET   # whsec_… (two space-separated during a rotation)
```

```toml
[vars]
MEDIA_WEBHOOK_URL = "https://api.example.com/media-webhooks"
# MEDIA_WEBHOOK_EVENTS = "media.deleted,media.changed,transcode.complete"
```

Or in the config, where a plugin can also set it per scope through the request state (`updateRequestState(context, {
config: { webhooks } })`):

```typescript
import { createWorker, defaultPlugins } from "@devultur/self-host";

export default createWorker({
  plugins: defaultPlugins({
    webhooks: {
      url: "https://api.example.com/media-webhooks",
      secret: "whsec_…",
      events: ["media.deleted", "media.changed", "transcode.complete"],
    },
  }),
});
```

| `webhooks` field | What it does |
| --- | --- |
| `scope` | Names this webhook in queued events and transcode job tickets, which carry only the scope (default `config`; `env` is the variables). See [Secrets are never stored](#secrets-are-never-stored). |
| `url` | Where events go. It must be `https` on a public host: `http`, `localhost`, private, link-local, loopback and other special-purpose addresses (IPv4 and IPv6, including NAT64, 6to4 and IPv4-mapped forms) are refused, as are hostnames that spell a dotted IPv4 (`10.0.0.1.nip.io`). The event is logged and dropped. Redirects aren't followed. |
| `secret` | Signing secret, or several during a rotation. A webhook set per request may leave it out: see [Secrets are never stored](#secrets-are-never-stored). |
| `events` | Types sent. Default `media.deleted` and `media.changed`. Download, transcode and captions events only come when listed. |
| `allowUnsafeUrl` | Allows `http` and private hosts, for local development only (`MEDIA_WEBHOOK_ALLOW_UNSAFE_URL=true` with the variables). |

The URL check reads the URL as written: the Workers runtime has no DNS lookup, so a hostname that **resolves** to a
private address (your own DNS, a wildcard service spelled with dashes) isn't caught. Which hostnames a scope may use is
the operator's to decide; don't let untrusted users set `url` without your own allowlist.

A transcode keeps the webhook of the scope that launched it: its `original-deleted` and `transcode.*` events go there,
even though the runner's callbacks carry no scope.

### Secrets are never stored

Queued events keep only the target's `scope`, and a transcode job carries it signed in its job ticket, which the runner
echoes on every callback. Each delivery attempt resolves the scope again, to
its URL and the secrets in force then: a rotated or revoked secret takes effect for events already queued, and no
secret is written to a queue, KV or a log. `env` resolves from the variables; `staticConfig` (from `defaultPlugins`)
resolves its own `webhooks`; a plugin that sets `config.webhooks` per request must give each one a `scope` of its own
and resolve it with `resolveWebhookTarget`. Without a `scope`, `updateRequestState` (and `sendMediaEvents`) throws:
a queued event would otherwise resolve to another webhook than the one direct delivery uses.

A webhook set per request can leave its `secret` out, so it's never in the request state: the request only needs the
`url` and `events` to decide what to send. The secret comes from your `resolveWebhookTarget` when a delivery or a job
callback is signed, and only then. The `env` and `config` scopes still need theirs inline, since nothing resolves them
later.

```typescript
const appWebhooks: WorkerPlugin = {
  name: "app-webhooks",
  middleware: {
    afterAuth: [
      async (context, next) => {
        const appId = getRequestState(context).context?.appId as string;
        const { url, events } = await webhookSettingsOf(appId); // no secret
        updateRequestState(context, { config: { webhooks: { scope: `app:${appId}`, url, events } } });
        await next();
      },
    ],
  },
  // URL, events and the secrets in force: called when signing.
  resolveWebhookTarget: (env, scope) => (scope.startsWith("app:") ? webhookOf(scope.slice(4)) : null),
};
```

A scope that no longer resolves when its event is delivered drops the event (`undeliverable` in the delivery log). So
a `resolveWebhookTarget` that can't reach its store (a timeout, a failed fetch) should throw, not return null: a thrown
error leaves the queued events unacknowledged, and the queue retries them.

### Retries with a queue

Without a queue, each event gets one attempt after the response, and at most 10 per request
(`MAX_DIRECT_DELIVERIES`; the rest are logged as dropped), since each costs subrequests. Bind a queue to retry
failures and for bulk changes (a hold on a prefix, a prefix delete). A request's events go to the queue in one
`sendBatch` per 100. If the queue still refuses a batch after three tries, its events get that single direct attempt
instead, to the endpoint their scope resolves to then, and the rest are logged as dropped. `sendMediaEvents` rejects, so
you can send them again; pass it the `plugins` of your consumer to do as a request does.

A transcode reports its end again when it got no answer. Every report of the same run's end carries the same event `id`,
so a receiver that ignores the ids it already handled applies it once.

```toml
[[queues.producers]]
binding = "WEBHOOK_QUEUE"
queue = "media-webhooks"

[[queues.consumers]]
queue = "media-webhooks"
max_retries = 7
dead_letter_queue = "media-webhooks-dlq"
```

```typescript
import { createWebhookConsumer, createWorker, defaultPlugins } from "@devultur/self-host";

const plugins = defaultPlugins({ webhooks: { url: "https://api.example.com/media-webhooks", secret: "whsec_…" } });
export default {
  fetch: createWorker({ plugins }).fetch,
  // The same plugins: the consumer resolves each message's scope through them.
  queue: createWebhookConsumer({ plugins }),
};
```

With only the `MEDIA_WEBHOOK_*` variables, `deliverWebhooks` is that consumer with no plugins.

A failed attempt is retried after 30 seconds, 2 minutes, 10 minutes, 1 hour, then every 6 hours: 8 attempts in all,
over about 19 hours. After the last one the event goes to the dead-letter queue: the queue's own `dead_letter_queue` (keep
`max_retries = 7`), or a `WEBHOOK_DLQ` producer binding when you bind one. Each attempt is signed again, so a late
retry still passes the receiver's timestamp check.

### Delivery log

Each event's last attempt is recorded in `MEDIA_KV` at `webhook-delivery:{eventId}` for 7 days: `status`
(`delivered`, `retrying`, `failed`, `dead-lettered`, `undeliverable`, or `dropped` past the direct-delivery cap), its `scope` and `url`, `attempts`, the
last `responseStatus` and `error`.
`readDeliveryRecord(env.MEDIA_KV, eventId)` reads it.

To keep every attempt, not only the last, give a plugin an `onWebhookDelivery` hook. It gets each record as it's
written, with the event, both for direct deliveries and in the queue consumer (create the consumer with the same
plugins: `createWebhookConsumer({ plugins })`). A hook that throws is logged and changes nothing about the delivery.

```typescript
const deliveryHistory: WorkerPlugin = {
  name: "delivery-history",
  onWebhookDelivery: (env, { event, record }) => saveAttempt(env, { eventId: event.id, ...record }),
};
```

### Testing an endpoint

`sendTestWebhook(context)` sends a `webhook.test` to the request's webhook right away, never through the queue, and
returns its delivery record: show it to whoever set the endpoint up. The Worker has no route for it; mount one with a
plugin, behind the Worker's authentication. Not under `/v1/webhooks/`: those routes check their own credential and
skip the Worker's.

```typescript
import { sendTestWebhook, type WorkerApp, type WorkerPlugin } from "@devultur/self-host";
import { Hono } from "hono";

const webhookTest: WorkerPlugin = {
  name: "webhook-test",
  routes: [
    {
      path: "/v1/webhook-test",
      app: new Hono<WorkerApp>().post("/", async (context) => context.json(await sendTestWebhook(context))),
    },
  ],
};
```

Pass `{ scope }` to test the webhook of another scope, resolved by your plugins' `resolveWebhookTarget`. It returns
`null` when no webhook resolves. A webhook whose secret doesn't resolve, or whose URL is unsafe, comes back
`undeliverable`, with no request made. The record goes to the delivery log and to `onWebhookDelivery` hooks like any
other.

## Delivering events your own way

A plugin with `onMediaEvent` gets every `media.*` event (and the `transcode.*` and `captions.*` types the scope's
`events` lists) after the response. While any plugin has one, the Worker's own delivery is skipped: no request, no
queue message, no delivery log.

```typescript
const eventsToQueue: WorkerPlugin = {
  name: "events-to-queue",
  onMediaEvent: async (context, event) => {
    await context.env.EVENTS.send({ scope: getRequestState(context).storagePrefix, event });
  },
};
```

The request of some events has no scope of its own, only the plugin context that `getRouteResult(context)` gives back:

- a runner callback (`original-deleted` after a transcode): `transcodeJob?.context`, of the request that launched the job;
- a download (`download.*`, only the types the scope's `events` lists): `redeemedLink ?? refusedLink`, with the `context`
  and `storagePrefix` of the request that created the link. The scope has to resolve (`resolveWebhookTarget`) to a
  webhook with its URL and secret, even though your hook does the delivery.

## Deleting a prefix from your own code

`deletePrefixRespectingLocks` sends nothing by itself. Its `onDeleted` gets what each call deleted; turn that into one
`media.deleted` per media with `mediaDeletedEvents` and send them with `sendMediaEvents`:

```typescript
import { deletePrefixRespectingLocks, mediaDeletedEvents, sendMediaEvents } from "@devultur/self-host";

const result = await deletePrefixRespectingLocks({
  mediaBucket: env.MEDIA_BUCKET,
  keysBucket: env.KEYS_BUCKET,
  prefix: "apps/a1/",
  onDeleted: (deleted) => sendMediaEvents(env, mediaDeletedEvents(deleted, { reason: "purge" })),
});
```

A media whose files were all kept gets no event, nor does a video whose outputs were deleted while its locked
original stayed. A media gets its event from the call that deletes its original. Without a queue, at most 10 events per call are
delivered. To fill `retainedCount`, build the
events after the call instead, from everything `onDeleted` collected and `retained: result.retained`.
