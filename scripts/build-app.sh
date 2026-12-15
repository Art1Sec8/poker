#!/usr/bin/env bash
# Build the self-contained web bundle for the iPhone app into ./out.
# API routes need a server, so they are set aside for this build only.
set -euo pipefail
cd "$(dirname "$0")/.."

stash="$(mktemp -d)"
restore() { [ -d "$stash/api" ] && mv "$stash/api" src/app/api; rmdir "$stash" 2>/dev/null || true; }
trap restore EXIT
mv src/app/api "$stash/api"

rm -rf out
APP_EXPORT=1 npx next build
echo "Bundle ready in ./out"
