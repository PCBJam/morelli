#!/usr/bin/env bash
# ./deploy.sh uses the original PCBJam install; other installs supply both files.
set -Eeuo pipefail
cd "$(dirname "$0")"
fail() { echo "deploy: $*" >&2; exit 1; }

case "$#" in
    0) profile=profiles/pcbjam.json; secrets=.env.deploy ;;
    2) profile="$1"; secrets="$2" ;;
    *) fail "usage: ./deploy.sh [profiles/<install>.json <secrets-file>]" ;;
esac

[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -ge 22 ] || fail "Node >= 22 required"
[ -f "$secrets" ] || fail "missing secrets file: $secrets"
account="$(jq -er '.account_id | select(test("^[a-f0-9]{32}$"))' "$profile")"
worker="$(jq -er '.name | select(test("^[a-z0-9-]+$"))' "$profile")"
subdomain="$(jq -er '.workers_dev_subdomain | select(test("^[a-z0-9-]+$"))' "$profile")"
bucket="$(jq -er '.bucket | select(test("^[a-z0-9][a-z0-9-]+$"))' "$profile")"
url="https://$worker.$subdomain.workers.dev"
echo "Deploying $worker on account $account with bucket $bucket at $url"

umask 077
scratch="$(mktemp -d)"
config="$scratch/wrangler.json"
cleanup() { rm -f "$scratch/secrets.json" "$config"; }
trap cleanup EXIT

# Keep the named install independent of any credentials already in the shell.
unset SCREENSHOTS_S3_ENDPOINT SCREENSHOTS_S3_ACCESS_KEY_ID SCREENSHOTS_S3_SECRET_ACCESS_KEY
unset GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET SESSION_SECRET ALLOWED_EMAILS DISCORD_WEBHOOK_URL
set -a
source "$secrets"
set +a
for key in SCREENSHOTS_S3_ENDPOINT SCREENSHOTS_S3_ACCESS_KEY_ID SCREENSHOTS_S3_SECRET_ACCESS_KEY \
           GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET SESSION_SECRET ALLOWED_EMAILS; do
    [ -n "${!key:-}" ] || fail "$secrets is missing $key"
done
export CLOUDFLARE_ACCOUNT_ID="$account"
unset CLOUDFLARE_ENV
if ! [ "$profile" -ef profiles/pcbjam.json ]; then
    storage_account="$(jq -er '.storage_account_id | select(test("^[a-f0-9]{32}$"))' "$profile")"
    [ "$SCREENSHOTS_S3_ENDPOINT" = "https://$storage_account.r2.cloudflarestorage.com" ] || fail "S3 endpoint differs from profile"
fi

pnpm install --frozen-lockfile
node scripts/install-config.mjs "$profile" "$config"
pnpm exec wrangler whoami --config "$config" 2>&1 | grep -F "$account" >/dev/null \
    || fail "Wrangler cannot access account $account"
pnpm run build
SCREENSHOTS_S3_BUCKET="$bucket" pnpm exec tsx scripts/check-storage.ts
jq -n '{
    SCREENSHOTS_S3_ENDPOINT: env.SCREENSHOTS_S3_ENDPOINT,
    SCREENSHOTS_S3_ACCESS_KEY_ID: env.SCREENSHOTS_S3_ACCESS_KEY_ID,
    SCREENSHOTS_S3_SECRET_ACCESS_KEY: env.SCREENSHOTS_S3_SECRET_ACCESS_KEY,
    GITHUB_CLIENT_ID: env.GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET: env.GITHUB_CLIENT_SECRET,
    SESSION_SECRET: env.SESSION_SECRET, ALLOWED_EMAILS: env.ALLOWED_EMAILS,
    DISCORD_WEBHOOK_URL: (env.DISCORD_WEBHOOK_URL // "")
} | with_entries(select(.value != ""))' > "$scratch/secrets.json"
pnpm exec wrangler deploy --config "$config" --secrets-file "$scratch/secrets.json"

# A newly created workers.dev route can briefly return 404 after publication.
for attempt in 1 2 3 4 5 6; do
    if curl -fsS --max-time 10 -o /dev/null "$url/"; then break; fi
    [ "$attempt" != 6 ] || fail "app root unavailable"
    sleep 2
done
curl -fsSI "$url/" | grep -i 'x-robots-tag' >/dev/null || fail "missing X-Robots-Tag"
code="$(curl -s -o /dev/null -w '%{http_code}' "$url/api/auth/me")"
[ "$code" = 401 ] || fail "anonymous session returned $code (expected 401)"
echo "deploy: OK — $url"
