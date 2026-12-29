# Decisions

One line per decision made without asking.

- Node was not installed, so the official Node LTS (v26.15.1) is unpacked into `.tools/node`; every script prepends it to PATH via `scripts/env.sh`. No system install.
- PostgreSQL is not used: nothing in SafeTrace needs a database (everything runs in the browser or CLI), and no PostgreSQL binaries exist on this machine.
- The browser test plants secrets only in structured places (headers, cookies, query, JSON, forms, base64 blobs); free-text HTML and URL paths are known gaps measured by the benchmark instead.
- Playwright uses its bundled Chromium if installed, otherwise the system Chrome (channel 'chrome'); nothing is downloaded.
- Real-site recording: 9 of the 30 listed sites blocked the headless visit (HTTP 401/403/503 or timeout) and are skipped, as the brief says; the count is reported as measured.
- Honesty note: the rule rejecting word-like values without digits (e.g. credentials: "same-origin") and the leak-check fixes were made after real recordings showed leak-check blocks. Real-site numbers are therefore not fully independent of development; the held-out generated set is.
- docs/screenshot.png shows the running production build with the built-in sample (realistic but made-up data), so no real site's cookies end up in a committed image.
- Extras done: GitHub Actions CI (.github/workflows/ci.yml) and a GitHub Pages deploy (.github/workflows/pages.yml); the vite base is './' so the build works under a sub-path.
