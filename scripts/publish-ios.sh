#!/usr/bin/env bash
# Publish the iOS install page and signed shortcut to https://videosaver-8mu.pages.dev/
# Requires CLOUDFLARE_API_TOKEN in the environment.
set -euo pipefail
cd "$(dirname "$0")/.."
npx --yes wrangler@4 pages deploy ./site --project-name videosaver --branch main --commit-dirty=true
