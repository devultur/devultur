# Plugins

The media Worker is built from plugins. `createWorker()` is `createWorker({ plugins: defaultPlugins() })`: the
Worker secret auth, the rules of every request, the credential policy and download links are plugins that use the
same API as yours. Add plugins to extend the Worker, or replace a default one.

```typescript
import { createWorker, defaultPlugins } from "@devultur/self-host";
import { usageLog } from "./plugins/usage-log";

export { DownloadGrants, DownloadLink } from "@devultur/self-host";

export default createWorker({
  plugins: [...defaultPlugins({ transcode: { maxResolution: "1080p" } }), usageLog()],
});
```

## Default plugins

| Plugin | What it does |
| --- | --- |
| `staticConfig(config)` | Applies the [rules](self-host.md#rules) to every request. Put it first: later plugins narrow it. |
| `workerSecretAuth()` | Control routes require `Authorization: Bearer <WORKER_AUTH_SECRET>`; the transcode runner uploads with the same secret. |
| `credentialPolicy(options?)` | Decides before a credential is issued. Without options it issues what is asked; `maxTtlSeconds: { viewer: 3600 }` caps a kind. |
| `downloadLinks()` | `POST /v1/token/download` and `GET /v1/download/<id>` (needs the `DOWNLOAD_LINKS` Durable Object), and download grants: `/v1/token/grant` and `/v1/grant/*` (also need `DOWNLOAD_GRANTS`). Without it they answer `404`. |

`createWorker()` refuses to start when no plugin authenticates requests, so dropping `workerSecretAuth()` without
an auth plugin of yours fails at deploy, not in production.

## Writing a plugin

A plugin is an object:

```typescript
interface WorkerPlugin {
  name: string;
  middleware?: {
    beforeAuth?: MiddlewareHandler[];
    auth?: MiddlewareHandler[];
    afterAuth?: MiddlewareHandler[];
  };
  routes?: Array<{ path: string; app: Hono }>;
  issueCredential?: (context: Context, request: CredentialRequest) => CredentialDecision | Promise<CredentialDecision>;
  beforeLinkRedeem?: (context: Context, link: DownloadLinkInfo) => Response | null | Promise<Response | null>;
  authorizeGrant?: (context: Context, request: GrantAccessRequest) => Response | null | Promise<Response | null>;
  authorizeImageTransform?: (context: Context, request: ImageTransformRequest) => boolean | Promise<boolean>;
  authorizeLockChange?: (context: Context, request: LockChangeRequest) => LockChangeDecision | Promise<LockChangeDecision>;
  onLockAudit?: (context: Context, record: LockAuditRecord) => void | Promise<void>;
  onMediaEvent?: (context: Context, event: WebhookEvent) => void | Promise<void>;
  resolveWebhookTarget?: (env: WorkerEnv, scope: string) => WebhookConfig | null | Promise<WebhookConfig | null>;
  onWebhookDelivery?: (env: WorkerEnv, delivery: { event: WebhookEvent; record: DeliveryRecord }) => void | Promise<void>;
}
```

Middleware are [Hono](https://hono.dev) middleware. Every request goes through all plugins' `beforeAuth`, then
their `auth`, then their `afterAuth`, each phase in plugin order, and then the route:

- **`beforeAuth`**: work that doesn't need to know the caller, like rate limiting or an endpoint the plugin answers
  itself.
- **`auth`**: who is calling and what the request may touch. At least one plugin needs it.
- **`afterAuth`**: authorization and per-request rules, and anything that reads `context.res` after `await next()`
  (logs, metrics, cache purges).

`routes` are mounted after the Worker's own routes, behind every plugin's middleware.

## Request state

A plugin tells the routes about the current request with `updateRequestState(context, patch)`, and reads it with
`getRequestState(context)`. Top-level fields replace; `config`, `access` and `context` merge field by field.

| Field | What it does |
| --- | --- |
| `storagePrefix` | Prefix of every storage key the request touches (`""` = the bucket root). Keeps each of your apps in its own folder. |
| `cacheScope` | Keeps the request's cached copies apart from those of other requests with the same URL. Set it, to a stable id of the tenant, when `storagePrefix` depends on the credential and not only on the host: the edge cache and Cloudflare's images go by URL. Never a secret. |
| `config` | The [rules](self-host.md#rules), field by field over `staticConfig` |
| `access.authenticated` | The credential was verified. Without it, an upload URL only acts on the upload an authenticated `POST /v1/upload` created. |
| `access.trustedRead` | Serve private media without a viewer token. Only set it for a credential sent in `Authorization`, never for a `?token=` query. |
| `access.uploadGrant` | The credential is an upload token: `POST /v1/upload` stays inside its prefix |
| `runnerCredential` | Bearer the transcode runner uploads its outputs with (`workerSecretAuth()` sets the Worker secret) |
| `webhookCredential` | Bearer sent to a job's `callbackUrl`. Unset: `runnerCredential`; `""`: none. With a webhook configured the callback is also signed, so `""` leaves the signature as its only credential. |
| `context` | Plugin context: see below |

### Plugin context

`context` is any JSON a plugin attaches to the request. The Worker stores it with the uploads and download links the
request creates and in the transcode job, and hands it back when they're used: the upload PUT, a link redemption and
the runner's callbacks carry no credential, so it's how a plugin knows who started them. The Worker never reads it.

Type your plugin's keys by augmenting the interface:

```typescript
declare module "@devultur/self-host" {
  interface PluginContext {
    appId?: string;
  }
}

updateRequestState(context, { context: { appId: "web" } });
```

## Hooks

**`issueCredential`** runs before the Worker issues a viewer token, an upload token, a download link, a download grant
or the runner's service token. It gets the `kind`, the `scopes`, the `path` it is bound to and the requested `expiresAt` (epoch ms).
For a viewer token, `path` is there only when the request asks for [one media](security.md#tokens-for-one-media), and it
has no visibility: `video/<id>/` for a generated key, or `asset/a.zip`, with no trailing slash, for exactly that file.
Without `path`, the token opens everything your claims allow.
Return `{ allow: false, response }` to refuse, or `{ allow: true, expiresAt?, claims? }` to issue it: `expiresAt`
caps the expiry, and `claims` are added to a token. The hooks of every plugin run in order: the first refusal wins,
the earliest `expiresAt` applies, and the claims of all of them are added.
`pid`, `ppx` and `scopes` are reserved claim names: a hook that adds one makes the request fail with an error
that names the claim, since the delivery gate refuses any token that carries it.

```typescript
const viewerTokensOnlyRead: WorkerPlugin = {
  name: "viewer-tokens-only-read",
  issueCredential: (context, { kind, scopes }) => {
    if (kind === "viewer" && scopes.some((scope) => scope !== "media:read")) {
      return { allow: false, response: context.json({ error: "Viewer tokens only read" }, 403) };
    }
    return { allow: true };
  },
};
```

The Worker sets the claims that bound a token itself, and a plugin can't override them: `aud` is the storage
prefix it was issued under (without its trailing slash) and `scope` its space-separated scopes. The delivery gate
also enforces `res`, a path prefix its keys must fall under, when a plugin adds it. End it with `/` for a folder, or with
`$` for one exact file (`asset/a.zip$`): with neither, `asset/a.zip` also opens `asset/a.zip.bak`. When the request asks
for one media, the Worker signs the narrower of that media and your `res`, and answers `403 prefix_escalation` when
neither is inside the other, so a request never widens what your plugin allows. A plugin that reads `res` itself uses
`resourceCovers(res, path)` from `@devultur/self-host`, the gate's own rule, with the key's path without its visibility
(`relativeMediaPath(key)` from `@devultur/core`; `null` is a key no `res` opens). A token outside what its claims
allow gets `403 { "code": "token_rejected" }`; which claim failed is only logged.
A token signed with the names these claims had before 1.0 (`pid`, `ppx`, `scopes`) is refused as invalid.

**`beforeLinkRedeem`** runs before `GET /v1/download/<id>` spends a use of a link. Return a `Response` to refuse it
(the use isn't spent), or `null` to let it go on. It gets the link's `storagePrefix`, `key` and plugin `context`.

**`authorizeGrant`** runs before a download grant is used, once the Worker checked the grant is live and belongs to the
request's storage prefix: `action` is `head`, `issue-link`, `delete-file` or `revoke` (its bearer), or `owner-revoke`
(the owner, by its public id). It also gets the `grant` (its key, caps, `linksIssued`, metadata and the plugin `context`
it was issued with, never its secret). Return a `Response` to refuse (a refused link spends nothing), or `null`. Use it
to tie a grant to the credential that issued it, for example to refuse it once that credential is revoked.

**`authorizeImageTransform`** runs before an [image variant](self-host.md#image-transforms) that isn't stored is
generated, by the Worker or by Cloudflare Images. It gets the `key` of the original (without the storage prefix) and the
`params`. Return `false` to refuse it: the request is redirected to the original, which comes at its own size, shape and
weight. Every hook must allow it, and one that throws refuses. A stored variant is served without asking. Variants from
Cloudflare Images (a GIF's, for example) are never stored, so each request for one asks, and so does each new size of an
image that already has all the variants it may have. An image [optimized on upload](self-host.md#optimizing-images-on-upload)
asks once, with `isUpload: true`, and is stored as it came if you refuse. For example, to accept only the widths your pages ask for:

```typescript
// The first four are the thumbnails of <MediaLibrary> and <MediaPicker>.
const WIDTHS = new Set([96, 160, 192, 320, 640, 960, 1280, 1920]);

const onlyOurSizes: WorkerPlugin = {
  name: "only-our-sizes",
  authorizeImageTransform: (_context, { params, isUpload }) =>
    isUpload || (WIDTHS.has(params.width ?? 0) && !params.height && !params.fit && !params.quality),
};
```

Allow what else your pages ask for: an `<Image>` with a `width` and a `height` sends both, and `buildPosterUrls` asks for
`format=avif` without a width. A size you leave out doesn't fail, it only loads the heavier original, so look for `302`
answers while you test.

If your app can't list its sizes, count each address in the hook with a
[rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). That only slows
down a visitor who asks for random sizes.

**`authorizeLockChange`** runs before the Worker changes a lock ([Retention and holds](object-lock.md)):
`PUT /v1/lock/<key>` once per change, and `POST /v1/lock/hold` once per page. It gets:

- `action`: `set`, `extend`, `shorten`, `remove`, `hold` or `release`;
- `keys`, and the `prefix` of a bulk hold;
- `before` and `after`, the locks (`null` / `{ hold }` for a hold page).

Return `{ allow: false, response }` to refuse, or `{ allow: true }`. The first refusal wins. The hook also decides
the governance privilege: shortening or removing a governance retention takes `bypassGovernance: true` in the request
**and** at least one `authorizeLockChange` hook, with every hook allowing it. With no such hook, nothing can shorten a
governance retention.

This one lets only a records officer, who sends a second credential, shorten or remove a governance retention:

```typescript
import { isBearerOf } from "@devultur/core";
import type { WorkerPlugin } from "@devultur/self-host";

const recordsOfficer: WorkerPlugin = {
  name: "records-officer",
  authorizeLockChange: (context, { action }) => {
    if (action !== "shorten" && action !== "remove") return { allow: true };
    // Bound with `wrangler secret put RECORDS_OFFICER_SECRET`; the request still carries the Worker secret.
    if (isBearerOf(context.req.header("X-Records-Officer"), context.env.RECORDS_OFFICER_SECRET)) {
      return { allow: true };
    }
    return {
      allow: false,
      response: context.json({ error: "Only a records officer can shorten a retention", code: "officer_required" }, 403),
    };
  },
};
```

**`onLockAudit`** gets every [audit record](object-lock.md#audit) after the response (`waitUntil`): lock changes, the
lock set at upload, refused deletes and overwrites, and originals kept after a transcode. Use it to store the records
somewhere other than the default `__lock-audit/` objects, for example a database or a log pipeline. A failure is
logged and never reaches the caller.

```typescript
const auditToD1: WorkerPlugin = {
  name: "audit-to-d1",
  onLockAudit: async (context, record) => {
    await context.env.AUDIT_DB.prepare("INSERT INTO lock_audit (at, action, keys, record) VALUES (?, ?, ?, ?)")
      .bind(record.at, record.action, record.keys.join(" "), JSON.stringify(record))
      .run();
  },
};
```

**`onMediaEvent`** gets every media event (`media.deleted`, `media.changed`) after the response. While any plugin has
one, the Worker's own signed webhook isn't sent: deliver them your own way (a queue, a database, a webhook of
your own). See [Media webhooks](webhooks.md#delivering-events-your-own-way).

**`resolveWebhookTarget`** resolves a `config.webhooks.scope` your plugin sets to its URL and current secrets, when a
queued event or a transcode's callback is delivered: only the scope is ever stored. See
[Secrets are never stored](webhooks.md#secrets-are-never-stored).

**`onWebhookDelivery`** gets each record the delivery log writes, with its event: to keep a delivery history in your
own store, or to alert. See [Delivery log](webhooks.md#delivery-log).

## After the route

- `getRouteResult(context)` tells a middleware that runs after `await next()` what the route did: `redeemedLink`
  (the download link just redeemed), `refusedLink` (one that gave no file, when it reports it), `deliveredLink` (a promise of what went out of its file, when the link reports its
  downloads), `issuedGrant` and `revokedGrant` (a download grant, with its public id; a revoke
  says `by: "bearer"` or `"owner"`), `grantDeletedKey` (a grant deleted its file), `originalDeleted` (`transcode.complete` deleted the original),
  `originalRetained` (it kept a locked original instead) and
  `transcodeJob` (the job a runner callback belongs to, with its plugin `context`). A runner reports its start, its
  progress and its end, and every report has it: read `event` in the body to know which one it is. The start says how long the
  source is (`duration`) and how big, as it's shown (`width` and `height`, which the app's webhook doesn't get).
- `getPendingUpload(context)`, before the route, returns the upload an upload URL points to: its key, storage key,
  content type and plugin `context`. `cancelPendingUpload(context, uploadUrl)` makes an upload URL stop working, for
  a plugin that rejects an upload after `POST /v1/upload` created it.
- `parseEncodeMetrics(body)` reads the encode measurement of a runner's `transcode.complete`
  (see [Measuring encode cost](self-host.md#measuring-encode-cost)).

## Deleting from a plugin

A plugin route (or a scheduled handler next to the Worker) that deletes from `MEDIA_BUCKET` directly skips the
routes' lock checks. Delete a prefix with `deletePrefixRespectingLocks` instead, and read one object's lock with
`readObjectLock`: they keep retained files, their keys and their lock records, and stay within a subrequest bound
(see [Deleting a prefix from your own code](object-lock.md#deleting-a-prefix-from-your-own-code)). The storage
prefix of the request is `getRequestState(context).storagePrefix`. Its `onDeleted` option reports what it deleted, to
send `media.deleted` events (see [Media webhooks](webhooks.md#deleting-a-prefix-from-your-own-code)).

## Example plugins

Three small plugins in [`examples/plugins`](../../examples/plugins/src), typechecked and tested with the packages:

- **[`jwt-auth`](../../examples/plugins/src/jwt-auth.ts)** authenticates with JWTs from your identity provider
  (its JWKS, or a shared HS256 `JWT_SECRET`) instead of the Worker secret, and can map a claim to a storage
  prefix. The transcode runner keeps using the Worker secret, so a job outlives any user token.
- **[`usage-log`](../../examples/plugins/src/usage-log.ts)** records the bytes and requests of media delivery and
  download links, counted as they stream, into the log or a D1 table.
- **[`rate-limit`](../../examples/plugins/src/rate-limit.ts)** answers `429` to a client over its limit, with
  Cloudflare's Rate Limiting binding, before any token is verified.

[`worker.ts`](../../examples/plugins/src/worker.ts) puts them together.
