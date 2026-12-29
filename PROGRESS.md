# Progress

Start time: Tue Dec 29 10:00:18 AM IST 2026 (from `date`)
Extras cutoff (start + 2.5 h): 12:30 IST

## Log
- 10:00 Environment check. No Node on the machine: official Node v26.15.1 tarball downloaded into `.tools/node` (SHA256 verified). Chrome 159 at /usr/bin/google-chrome. Internet works.
- 10:05 Workspace scaffolded (npm workspaces, strict TS run directly by Node type stripping, ESLint, Vitest, Playwright, Vite+React).
- 10:12 packages/core: detection (names, formats, entropy, PII, nested JSON/form/base64/URL), counter labels, Aho-Corasick replacement, safe facts, leak check. Built-in sample generated at run time.
- 10:15 packages/diagnose: 11 rules (expired token, CORS, redirect loop, 429, cookie dropped, mixed content, slow server/network, first/knock-on failures, large response, missing cache headers, 5xx) + HTML report.
- 10:16 apps/cli (clean/diagnose/sample, exit codes 0/1/2/3) and apps/web (worker, waterfall, diagnosis, before/after table with untick, downloads, CSP connect-src 'none').
- 10:19 Benchmark generator + planting + evaluator; tuned on the DEV split only.
- 10:22 Real recording: 21/30 sites recorded (9 blocked headless visits).
- 10:24 41 unit tests and 3 Playwright tests passing.
- 10:28 Fixed leak-check blocks found on real files (word-like values, non-UTF-8 base64 bodies) and two slow regexes.
- 10:29 Full benchmark running. Next: README, LEARN, MY_PART, LICENSE, verify.sh, run.sh, screenshot.
- 10:31 Full benchmark + publish; README, LEARN, MY_PART, LICENSE, run.sh, verify.sh, screenshot written.
- 10:34 Extras: CI and Pages workflows, two more rules (duplicate requests, network errors) with tests.
- 10:36 Final ./run_benchmark.sh; now running ./verify.sh from a clean state (node_modules, dist, test output removed).
- 10:40 ./verify.sh from a clean state: ALL CHECKS PASSED. Build complete; only MY_PART.md steps remain.
