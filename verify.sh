#!/usr/bin/env bash
# One command to check everything: lint, types, unit tests, browser tests, an end-to-end smoke test,
# the required files, and leftover placeholder text. Prints PASS/FAIL per check.
set -uo pipefail
cd "$(dirname "$0")"
ROOT=$PWD
LOG_DIR="$ROOT/.verify-logs"
rm -rf "$LOG_DIR" && mkdir -p "$LOG_DIR"
FAILED=0

check() { # check "<name>" <command...>
  local name=$1; shift
  local log="$LOG_DIR/$(echo "$name" | tr ' /' '__').log"
  if "$@" >"$log" 2>&1; then
    echo "PASS  $name"
  else
    echo "FAIL  $name   (log: ${log#$ROOT/})"
    tail -n 15 "$log" | sed 's/^/      /'
    FAILED=1
  fi
}

# --- setup (only does work on a clean checkout) ---
check "node available" scripts/get-node.sh
source scripts/env.sh
if [ ! -d node_modules ]; then check "npm install" npm install --no-audit --no-fund; fi

# --- code quality ---
check "lint (eslint)" npx eslint .
check "type check (tsc strict)" npx tsc -p tsconfig.json
check "unit tests (vitest)" npx vitest run
check "browser tests (playwright, production build)" npx playwright test

# --- end-to-end smoke test: CLI, web build, run.sh ---
smoke_cli() {
  local d; d=$(mktemp -d)
  node apps/cli/src/main.ts sample -o "$d/in.har" || return 1
  node apps/cli/src/main.ts clean "$d/in.har" -o "$d/out.har" --report "$d/report.html" || return 1
  # Every value the cleaner found must be gone from the written file.
  node --input-type=module -e "
    import { readFileSync } from 'node:fs';
    import { parseHar, sanitize } from '@safetrace/core';
    const out = readFileSync('$d/out.har', 'utf8');
    const { redactions } = sanitize(parseHar(readFileSync('$d/in.har', 'utf8')));
    if (redactions.length < 5) throw new Error('too few redactions');
    for (const r of redactions) if (out.includes(r.original)) throw new Error('leaked ' + r.label);
    if (!readFileSync('$d/report.html', 'utf8').includes('SafeTrace report')) throw new Error('no report');
    console.log('clean ok,', redactions.length, 'values hidden');
  " || return 1
  node apps/cli/src/main.ts diagnose "$d/out.har"; [ $? -eq 1 ] || return 1   # sample has errors -> exit 1
  echo '{"x":1}' > "$d/bad.har"
  node apps/cli/src/main.ts diagnose "$d/bad.har"; [ $? -eq 2 ] || return 1   # invalid file -> exit 2
  rm -rf "$d"
}
check "smoke: CLI clean/diagnose/exit codes" smoke_cli

smoke_web() {
  grep -q "connect-src 'none'" apps/web/dist/index.html || { echo "CSP missing in build"; return 1; }
  ./run.sh >"$LOG_DIR/run_sh_server.log" 2>&1 &
  local pid=$!
  local ok=1
  for _ in $(seq 1 60); do
    if curl -sf http://localhost:4173/ | grep -q "connect-src 'none'"; then ok=0; break; fi
    sleep 1
  done
  pkill -P $pid 2>/dev/null; kill $pid 2>/dev/null; pkill -f "vite preview --port 4173" 2>/dev/null
  wait $pid 2>/dev/null
  grep -q "http://localhost:4173" "$LOG_DIR/run_sh_server.log" || ok=1
  return $ok
}
check "smoke: run.sh serves the app with CSP" smoke_web

# --- required files ---
files_exist() {
  local missing=0
  for f in verify.sh run.sh run_benchmark.sh README.md docs/screenshot.png LEARN.md CV_NUMBERS.md MY_PART.md LICENSE \
           .gitignore DECISIONS.md PROGRESS.md results/bench.json results/real_sites.json bench/sites.txt; do
    [ -s "$f" ] || { echo "missing or empty: $f"; missing=1; }
  done
  [ -x verify.sh ] && [ -x run.sh ] && [ -x run_benchmark.sh ] || { echo "scripts not executable"; missing=1; }
  file docs/screenshot.png | grep -q "PNG image" || { echo "screenshot is not a PNG"; missing=1; }
  grep -q "Copyright (c) 2026 Tanmay Sharma" LICENSE || { echo "LICENSE text"; missing=1; }
  return $missing
}
check "required files exist" files_exist

no_placeholders() {
  local bad=0
  if grep -nE "TODO|TBD|FIXME|PLACEHOLDER|XXX|lorem ipsum|\{\.\.\.\}|to fill this section" \
       README.md LEARN.md CV_NUMBERS.md MY_PART.md DECISIONS.md; then bad=1; fi
  if grep -rnE "TODO|TBD|FIXME|XXX" packages/*/src apps/*/src bench scripts tests --include='*.ts' --include='*.tsx' --include='*.sh'; then bad=1; fi
  grep -q "^| Files |" README.md || { echo "README results table missing"; bad=1; }
  grep -q '\\newcommand{\\stCaught}{[0-9]' CV_NUMBERS.md || { echo "CV numbers not filled"; bad=1; }
  return $bad
}
check "no placeholder text left" no_placeholders

echo ""
if [ $FAILED -eq 0 ]; then
  echo "ALL CHECKS PASSED"
  exit 0
else
  echo "SOME CHECKS FAILED"
  exit 1
fi
