#!/usr/bin/env bash
# Runs the whole benchmark and publishes the numbers into README.md (and a local, gitignored CV_NUMBERS.md).
#   ./run_benchmark.sh            record real sites if not yet recorded, then benchmark
#   ./run_benchmark.sh --no-record  skip recording (offline)
set -euo pipefail
cd "$(dirname "$0")"
source scripts/env.sh
[ -d node_modules ] || npm install --no-audit --no-fund

if [ "${1:-}" != "--no-record" ]; then
  if [ "$(ls real_hars/*.har 2>/dev/null | wc -l)" -eq 0 ]; then
    echo "Recording real public home pages (needs internet)…"
    node bench/record.ts || echo "Recording failed; the real-site sets will be reported as not measured."
  fi
fi

node bench/run.ts
node bench/publish.ts
