#!/usr/bin/env bash
# Rebuild the dashboard against an API URL and deploy it to Cloudflare (free, assets-only Worker).
# Usage: deploy/cloudflare-dashboard/redeploy.sh https://<your-tunnel>.trycloudflare.com
set -euo pipefail
API_URL="${1:?usage: redeploy.sh <public API URL>}"
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE/../../frontend"
VITE_API_URL="$API_URL" npx vite build --outDir "$HERE/dist" --emptyOutDir
cd "$HERE"
cf deploy ./dist
