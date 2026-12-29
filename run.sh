#!/usr/bin/env bash
# Starts SafeTrace with one command: builds the web app and serves the production build
# (with its strict Content-Security-Policy) on http://localhost:4173.
set -euo pipefail
cd "$(dirname "$0")"
source scripts/env.sh
[ -d node_modules ] || npm install --no-audit --no-fund
npm run build --silent
echo ""
echo "SafeTrace is running. Open: http://localhost:4173"
echo "(Ctrl+C to stop. Command line: node apps/cli/src/main.ts --help)"
echo ""
exec npm run preview --silent -w @safetrace/web
