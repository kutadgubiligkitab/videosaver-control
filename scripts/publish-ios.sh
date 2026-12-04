#!/usr/bin/env bash
# Publish the iOS install page and signed shortcut to the public Cloudflare URL.
# Requires CLOUDFLARE_API_TOKEN in the environment.
set -euo pipefail
cd "$(dirname "$0")/.."
npx --yes wrangler@4 deploy
