# SafeTrace

**Remove secrets from HAR files and still find the bug, without the file leaving your computer.**

Support teams ask customers for HAR files (recordings of a page's network traffic) to debug website problems, but those files often carry live session cookies, tokens and personal data; stolen HAR files played a part in Okta's 2023 support breach. Deleting everything sensitive makes the file useless for debugging. SafeTrace replaces each secret with a consistent label such as `<SESSION_1>`, so an engineer can still see that request 4 and request 9 used the same token and that it had expired, and it runs entirely in the browser (or on the command line) with no upload.

Free HAR sanitizers already exist, including Cloudflare's. **What is new here is measuring that the diagnosis is the same before and after cleaning**: SafeTrace ships 13 diagnosis rules and a benchmark that checks, file by file, that the same rules fire on the same requests in the original and the cleaned file.

![SafeTrace running on the built-in sample](docs/screenshot.png)

## Quick start

Needs Node.js 22.18 or newer (SafeTrace runs its TypeScript directly with Node's type stripping). If Node is missing, `scripts/env.sh` picks up a local copy in `.tools/node`.

```bash
./run.sh
```

Then open http://localhost:4173, click **Try the sample** or drop a `.har` file.

Command line:

```bash
node apps/cli/src/main.ts clean in.har -o out.har --report report.html
node apps/cli/src/main.ts diagnose in.har
```

After `npm install`, the same commands are available as `npx safetrace clean …` and `npx safetrace diagnose …`.

| Exit code | Meaning |
|---|---|
| 0 | `clean`: file written, leak check passed. `diagnose`: no error-level findings |
| 1 | `diagnose`: at least one error-level finding |
| 2 | bad arguments, or the input is not a valid HAR file |
| 3 | `clean`: the leak check found a secret in the output, so nothing was written |

Checks: `./verify.sh` (lint, types, unit tests, browser tests, end-to-end smoke test). Benchmark: `./run_benchmark.sh`.

## How it works

```mermaid
flowchart LR
  A[HAR file] -->|File object| W[Web Worker]
  subgraph W[Web Worker / CLI process]
    P[parseHar] --> D[detectSecrets<br/>names · formats · entropy · PII<br/>nested JSON · forms · URL · base64]
    D --> L[Labeler<br/>value → &lt;TYPE_n&gt;]
    L --> R[replace every encoding<br/>Aho-Corasick]
    R --> F[safe facts<br/>type · length · JWT alg/exp]
    F --> K{leak check<br/>raw · URL · base64}
    P --> G1[diagnose original]
    F --> G2[diagnose clean]
  end
  K -->|passed| O[clean.har + report.html]
  K -->|failed| X[download blocked]
  G1 --> S{same findings?}
  G2 --> S
```

1. **Parse** (`packages/core/src/har.ts`) in a Web Worker so a 100 MB file never freezes the page.
2. **Detect** (`packages/core/src/detect.ts`) in layers: key names (`Authorization`, `sid`, `api_key`, `password`…), known formats (JWT, AWS/GitHub/Stripe/Slack/Google/OpenAI/GitLab/SendGrid/npm/Hugging Face keys, private keys, OAuth `code`/`access_token` in URLs), high-entropy values in key/value positions, and personal data (emails, formatted phone numbers, card numbers that pass the Luhn check). Values that are themselves JSON, URL-encoded forms or base64 are unpacked and inspected too.
3. **Label** (`labeler.ts`): each distinct value gets `<TYPE_n>` from a per-type counter. Never a hash: a hash of a phone number or short password can be reversed by guessing.
4. **Replace** (`sanitize.ts`, `matcher.ts`): every secret in every encoding (raw, URL-encoded, `\/`-escaped) is replaced in one Aho-Corasick pass over every string in the file; base64 blobs that hid a secret are decoded, cleaned and re-encoded.
5. **Keep safe facts** in `log._safetrace`: type, length, and for a JWT its algorithm and expiry. This is what lets the expired-token rule give the same answer on the clean file.
6. **Leak check** (`leakcheck.ts`): search the output for every original value raw, URL-encoded, and as base64 at all three byte alignments. Any hit blocks the download (web) or exits with code 3 (CLI).
7. **Diagnose** (`packages/diagnose`): expired token, CORS failure, redirect loop, 429, cookie dropped by SameSite/Secure, mixed content, slow server vs slow network, first failure vs knock-on failures, very large responses, missing cache headers, 5xx, repeated identical requests, and network-level failures (DNS, refused connection, ad blocker). Each finding lists the exact requests and a next step.

The production web build carries `Content-Security-Policy: … connect-src 'none'` (see `apps/web/vite.config.ts`), so the page cannot send the file anywhere, even through a bug or a compromised dependency. The Playwright test checks that no request is made after the page loads and that `fetch` to the outside is blocked.

## Results

<!-- BENCH:START -->
Produced by `./run_benchmark.sh` on 2026-12-29 (node v26.15.1); raw numbers in [results/bench.json](results/bench.json).
Real sites recorded: 21 of 30 attempted.

| Measure | Held-out generated | Real sites | Real + planted |
|---|---|---|---|
| Files | 123 | 21 | 21 |
| Planted secrets caught | 91.9% of 707 | n/a (nothing planted) | 88.6% of 210 |
| False alarms per file | 0 | not measurable (unlabelled) | not measurable |
| Values hidden per file | 5.3 | 64.5 | 73.1 |
| Same diagnosis before/after | 100% | 100% | 100% |
| Files blocked by leak check | 0 | 0 | 0 |
| Injected faults found | 118/119 (99.2%) | n/a | n/a |

| Secret type | Held-out generated: caught/planted | Real + planted: caught/planted |
|---|---|---|
| JWT | 68/68 (100%) | 31/31 (100%) |
| API_KEY | 72/72 (100%) | 14/14 (100%) |
| SESSION | 87/88 (98.9%) | 24/27 (88.9%) |
| PASSWORD | 57/70 (81.4%) | 18/26 (69.2%) |
| OAUTH | 67/74 (90.5%) | 21/22 (95.5%) |
| TOKEN | 46/78 (59%) | 11/18 (61.1%) |
| SECRET | 54/58 (93.1%) | 15/20 (75%) |
| EMAIL | 72/72 (100%) | 18/18 (100%) |
| PHONE | 62/62 (100%) | 19/19 (100%) |
| CARD | 65/65 (100%) | 15/15 (100%) |
| **All** | **650/707 (91.9%)** | **186/210 (88.6%)** |

A 103 MB file (709 requests): 7.3 s end to end (6.4 s cleaning + leak check), peak memory 550 MB, leak check passed.
<!-- BENCH:END -->

How to read it:

- **Held-out generated** files are 50% of 240 synthetic sessions (fixed seed). Rules were developed while looking only at the other half (`node bench/run.ts --split dev`); held-out misses are never printed.
- **Real sites** are logged-out visits to public home pages (`bench/sites.txt`; sites that block headless browsers are skipped). Nothing is planted, so false alarms cannot be counted: there is no answer key for which of a real site's cookies are "secret".
- **Real + planted** are copies of the real files with 10 fake secrets each, inserted at random places and in random encodings. "Caught" means the value appears nowhere in the cleaned file, raw, URL-encoded or base64.
- **Same diagnosis** means the same rules fire on exactly the same requests before and after cleaning.

## Limitations (honest)

- **Free text and URL paths are weak spots.** A random token written into HTML text, an HTML comment or a URL path, with no telling key name, is only caught if it has a known format (JWT, vendor key prefix) or, in paths, is long (24+ characters) and random-looking. Passwords in URL paths are not caught. These are the biggest groups of misses in the dev set.
- **Hex tokens under "safe" names** (`nonce`, `hash`, `id`…) are not flagged: plain hex and UUIDs are treated as ids unless the key name says otherwise, to avoid flagging every asset hash and trace id.
- **Values shorter than 6 characters are never hidden**: replacing a 4-character string everywhere would wreck the file.
- **Personal data coverage is narrow**: emails, formatted phone numbers and card numbers only. Names, addresses, IP addresses and free-form personal text are not detected.
- **Real-site false alarms are not measured**, only how many values were hidden per file. Tracking cookies are hidden when their value looks random; some public values (Google Maps keys, support email addresses) are hidden too.
- **Not fully independent tuning on real files:** two fixes (rejecting word-like values such as `credentials: "same-origin"`, and cleaning non-UTF-8 base64 bodies) were made after the leak check blocked real recordings. The held-out generated set was not used for development.
- **Generated data was written by the same author as the rules**, so fault detection on it (and secret detection) is an optimistic upper bound, not a field measurement.
- The 100 MB timing is for the Node.js pipeline (`bench/perf-child.ts`); the browser worker runs the same code but its timing was not benchmarked separately.
- Diagnosis rules are heuristics: "registrable domain" is the last two host labels (no public-suffix list), and CORS checks rely on Chrome's `_resourceType` when present.

## Project layout

| Path | What it is |
|---|---|
| `packages/core` | HAR parsing, detection, labelling, replacement, leak check, fake-secret generators, built-in sample |
| `packages/diagnose` | Diagnosis rules (one file each in `src/rules/`) and the one-page HTML report |
| `apps/web` | React + Vite app; all work happens in `src/worker.ts` |
| `apps/cli` | `safetrace clean` / `diagnose` / `sample` |
| `bench/` | Real-site recorder, planting, generator, evaluator, runner, publisher |
| `tests/e2e` | Playwright tests against the production build |
| `results/` | `bench.json` (all numbers) and `real_sites.json` (sites and totals) |

## How this was built

SafeTrace was built with [Claude Code](https://claude.com/claude-code) from the brief in this folder, working alone end to end: code, tests, benchmark, recordings and documents. Decisions taken without a human are listed in [DECISIONS.md](DECISIONS.md) and the build log is in [PROGRESS.md](PROGRESS.md). Every number above comes from `results/bench.json`, written by `./run_benchmark.sh`.

## License

MIT, see [LICENSE](LICENSE).
