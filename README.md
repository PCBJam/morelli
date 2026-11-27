# morelli

**Screenshot review and promotion** for Playwright and CI: browse each CI run's screenshots,
compare them against the baselines, and promote selected screenshots (single or
bulk) to become the new baselines — entirely from the UI. R2 is the source of
truth; nothing touches git.

Staging: <https://pcbjam-morelli-staging.pcbjam-staging.workers.dev>

## Architecture

Each installation is one Cloudflare Worker. The original installation (`pcbjam-morelli-staging`, **staging** CF account) serves
a Hono API under `/api/*` plus the React/Vite SPA served as Workers Assets.
No database — GitHub OAuth proves an email, `ALLOWED_EMAILS` authorizes it,
and the session is a stateless HMAC-signed cookie.

The screenshot bucket `pcbjam-ci-screenshots` lives on the **prod** CF account,
so there is **no native R2 binding** — all access is over the S3 API
(aws4fetch) with a keypair from secrets. Do not "simplify" this to a binding;
it cannot work cross-account.

### Bucket layout

```
sha256/<64-hex>.png                          CAS blobs — immutable baseline bytes, no retention
runs/<pipeline>/<runId>/<engine>/<name>.png  per-CI-run uploads — 30-day lifecycle rule
runs/<pipeline>/<runId>/meta.json            written LAST by CI = upload-complete marker
baselines/<pipeline>/manifest.json           manifest v3 — THE source of truth (CI fetches this)
baselines/<pipeline>/history/<stamp>-<runId>.json   pre-promote snapshots (revert path)
```

The PCBJam installation configures `pcbjam` (KiCad WASM e2e, repo PCBJam/pcbjam) and `closed-stack`
(apps/tests e2e, repo PCBJam/pcbjam-private). Canonical schemas live in
`src/shared/schemas.ts`; the CI uploader tools in both repos carry mirrored
copies (deliberate-copy convention).

### Promotion

Two-phase, chunked to respect the Worker subrequest budget:

1. `POST /api/promote/blobs` (≤25 items/call) — copy each run screenshot's
   verbatim bytes into the CAS, re-hashing with `crypto.subtle` first so a bad
   uploader sha can never poison the content-addressed store.
2. `POST /api/promote/commit` — one conditional manifest write (`If-Match` on
   the etag the client loaded; concurrent promotes get a 409), preceded by a
   history snapshot. Identical shas are skipped churn-free.

## Development

```sh
pnpm install
cp .dev.vars.example .dev.vars    # fill in (dev OAuth app, S3 keypair, BASELINES_PREFIX=baselines-dev/)
pnpm dev:worker                   # wrangler dev on :8787 (talks to the real bucket)
pnpm dev                          # vite on :5173, /api proxied to :8787 — open this one
pnpm test                         # vitest
pnpm typecheck
```

`.dev.vars` sets `BASELINES_PREFIX=baselines-dev/`, so local promotes can never
touch the real baselines. Seed the dev prefix (and the real one, once) with:

```sh
pnpm seed -- --pipeline pcbjam --from ../pcbjam-private/pcbjam/tests/screenshot-manifest.json \
    --prefix baselines-dev/ --env-file ../pcbjam-private/pcbjam/tests/.env
```

`scripts/spike-r2.ts` probes the conditional-write semantics the promote flow
depends on (`pnpm spike -- --env-file …`) — run it once against the real bucket
after any R2 API change of note.

## Deploy PCBJam

```sh
cp .env.deploy.example .env.deploy   # fill in
pnpm exec wrangler login             # or CLOUDFLARE_API_TOKEN in the shell
./deploy.sh
```

`deploy.sh` is pinned to the staging account id and refuses anything else;
secrets ship atomically with the Worker from `.env.deploy` (the Worker's secret
set is exactly that file — removing a line removes the secret).

## Deploy a separate installation

Use Node 22+, pnpm and jq. Copy `profiles/playwright-demo.json` for another installation.
Set its Worker name, account ID, workers.dev subdomain, storage account ID, bucket and pipeline slugs.
The first pipeline is the default UI route. Give each installation its own private bucket, GitHub OAuth
app and reviewer allowlist. Register the callback at `https://<worker>.<subdomain>.workers.dev/api/auth/callback/github`.
Create an R2 Object Read & Write keypair scoped to the new bucket. Set a 30-day lifecycle on `runs/`;
baseline manifests, history and content-addressed images live outside that prefix.

Copy the secret variable names from `.env.deploy.example` into a private, gitignored `*.local` file,
with the new app's OAuth credentials, allowed verified emails, S3 endpoint and keypair, and a fresh
session secret. For the Emergence test profile:

```sh
./deploy.sh profiles/playwright-demo.json .morelli-demo.local
```

For account-management commands, pass a generated config explicitly. Wrangler can prefer the
checkout's `wrangler.jsonc` account over `CLOUDFLARE_ACCOUNT_ID`.

```sh
pnpm install --frozen-lockfile
node scripts/install-config.mjs profiles/playwright-demo.json /tmp/morelli-demo-wrangler.json
pnpm exec wrangler r2 bucket info morelli-playwright-demo --config /tmp/morelli-demo-wrangler.json
```

### Upload from Playwright

The standalone demo runs with the pipeline slug `playwright-demo`. Upload PNGs to
`runs/<pipeline>/<numeric-attempt-id>/<engine>/<filename>.png`. Choose a fresh ID of up to 20
digits per attempt. Write `meta.json` last in the attempt folder. Version 1 requires
`schemaVersion`, `pipeline`, `runId`, `uploadedAt`, `e2e` and `screenshots`. Each screenshot
has a flat PNG name, engine slug, SHA-256 of the uploaded bytes, byte length, width and height.
GitHub fields are optional. Set `coverage` to `full` only for a complete suite, or `partial` for a subset.
Only a successful, explicitly full run can prune on a new installation. The PCBJam profile keeps
the existing behavior for v1 uploads that predate this field.

Open the run, select its screenshots and promote them. The first promotion creates a v3 manifest
with a create-only write. Concurrent changes return 409. Subsequent promotions use the manifest
ETag and save the previous version in history.

## One-time infra (already provisioned / for reference)

- R2 lifecycle rule on the prod account:
  `wrangler r2 bucket lifecycle add pcbjam-ci-screenshots expire-run-uploads runs/ --expire-days 30`
- GitHub OAuth apps: staging callback
  `https://pcbjam-morelli-staging.pcbjam-staging.workers.dev/api/auth/callback/github`,
  dev callback `http://localhost:5173/api/auth/callback/github`.
- CI write keypair (`CI_SCREENSHOTS_S3_WRITE_*` secrets in both repos) for the
  upload-run steps; this app's own keypair needs read+write+list.

### Annotated story reviews

An annotated run can pin screenshots of the PR target and the tested merge in the same run prefix. Its optional `stories.json` uses the version 1 format in `src/shared/story-review.ts`. Write all evidence first, then complete the upload with `storyReviewVersion: 1` and the tested merge SHA in the normal run marker. The review page at `/<pipeline>/runs/<runId>/stories?story=<id>&step=<id>` opens the referenced step in a continuous review of every story. Each step shows its status, original screenshots and notes. Paired screenshots open side by side. Equal-size pairs also support a draggable slider, outlined change regions and a pixel heatmap. The screenshot grid continues to use the approved baseline manifest.

The [standalone Playwright example](https://github.com/emergence-engineering/morelli-playwright-demo/pull/1) shows image capture, measured anchors, the `morelli-story-review` authoring workflow, and the corresponding GitHub summary.

**Hide unchanged** is on by default in private and shared story reviews. Turning it off restores every step with its original number. Direct links to an unchanged step show its context.

In a signed-in review, enable **Public review** and choose **Copy link**. Anyone with that link can read the full review and inspect its screenshots and comparisons. Each link is scoped to a snapshot of that review. Turning sharing off revokes subsequent requests for the page data and images. Turning it on again issues a fresh link. Shared evidence follows the run's storage retention.
