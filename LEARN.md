# Learn SafeTrace from zero

This guide assumes no background. Read it top to bottom once; afterwards use it as a map.
Every example comes from the built-in sample file (run `node apps/cli/src/main.ts sample -o sample.har` to get your own copy).
The sample is made up, but it is a realistic recording of a shop's web app.

1. Web basics you need
2. What a HAR file is and why it is dangerous
3. The big idea of SafeTrace
4. Every concept, in plain words
5. What each file does
6. One real example, traced step by step through the code
7. Why each design choice was made (and the alternative)
8. The benchmark, explained
9. 20 likely interview questions, with answers

---

## 1. Web basics you need

### HTTP requests and responses

When a browser loads a page it sends **requests** to servers and gets **responses** back. A request says *what* it wants (a **method** such as `GET` to read or `POST` to send data) and *where* (a **URL**). A response carries a **status code** and usually a **body** (HTML, JavaScript, JSON, an image…).

Status codes in groups: `2xx` success (`200 OK`), `3xx` go somewhere else (`302 Found` plus a `Location` header), `4xx` the client did something wrong (`401 Unauthorized`, `404 Not Found`, `429 Too Many Requests`), `5xx` the server broke (`500`, `503`). Status `0` in a recording means the browser never got a usable response (blocked, cancelled, network error).

Sample, request #7:

```
GET https://api.shop.example.com/v1/recommendations      → 401
```

### Headers

Headers are `name: value` lines attached to requests and responses. They carry metadata: content type, caching rules, who is asking, credentials. Names are case-insensitive.

```
request  #7   authorization: Bearer eyJhbGciOiJIUzI1NiIs…   (a credential)
request  #7   origin: https://shop.example.com              (which site the code runs on)
response #11  retry-after: 30                               (come back in 30 seconds)
```

### Cookies

A **cookie** is a small `name=value` the server asks the browser to store (`Set-Cookie` response header) and send back on later requests to that site (`Cookie` request header). Attributes control when it is sent: `Secure` (only over HTTPS), `HttpOnly` (JavaScript cannot read it), `SameSite=Strict|Lax|None` (whether it is sent on requests coming from *other* sites).

```
response #4   set-cookie: sid=<SESSION_1>; Path=/; Secure; HttpOnly; SameSite=Lax
request  #5   cookie: sid=<SESSION_1>; prefs=eyJlbWFpbCI6…; _ga=GA1.1.194079660.1768467600
```

### Sessions

HTTP itself forgets everything between requests. A **session** is how a site remembers you: after login it gives you a random **session id** (here the `sid` cookie) and keeps "this id = Alice" on the server. Whoever holds that id *is* Alice until it expires. That is why a session cookie in a HAR file is as good as a password.

### JWTs (JSON Web Tokens)

A **JWT** is a token you can read without asking the server: three base64url parts joined by dots, `header.payload.signature`. Header and payload are just JSON:

```
header  {"alg":"HS256","typ":"JWT"}
payload {"sub":"user_51244","iat":1768463700,"exp":1768467300,"scope":"read write"}
```

`exp` is the expiry time in seconds since 1970. The signature proves the server made it. Anyone holding a valid JWT can use it, so it is a secret, but its `alg` and `exp` are harmless facts that are very useful for debugging ("the token had expired 5 minutes before the request").

### CORS (Cross-Origin Resource Sharing)

An **origin** is scheme + host + port (`https://shop.example.com`). Browsers stop JavaScript on one origin from reading responses from another origin **unless** the other server says it is fine with the header `Access-Control-Allow-Origin`. For "unusual" requests the browser first sends an `OPTIONS` **preflight** to ask permission.

Sample, request #10: the page at `https://shop.example.com` calls `https://api.shop.example.com/v1/wishlist`; the response has **no** `Access-Control-Allow-Origin`, so the browser hides the response from the page. The server returned 200, but the app sees a failure. This confuses people a lot, which is why it is a diagnosis rule.

### CSP (Content-Security-Policy)

**CSP** is a header (or `<meta>` tag) where a page tells the browser what it is allowed to load and contact. SafeTrace's production page says `connect-src 'none'`: no `fetch`, no XHR, no WebSocket, no beacon to any server. So even if a bug or a malicious library tried to upload your HAR file, the browser would refuse. Our Playwright test proves it (`tests/e2e/clean.spec.ts`, "the CSP blocks any attempt to send data out").

---

## 2. What a HAR file is and why it is dangerous

A **HAR** (HTTP Archive) file is a JSON recording of every request and response a page made, exported from the browser's developer tools. Its shape:

```json
{ "log": { "entries": [ { "startedDateTime": "2026-01-15T09:00:05.600Z", "time": 46,
    "request":  { "method": "GET", "url": "https://api.shop.example.com/v1/recommendations",
                  "headers": [ { "name": "origin", "value": "https://shop.example.com" } ], "cookies": [] },
    "response": { "status": 401, "headers": [ { "name": "content-type", "value": "application/json" } ],
                  "content": { "mimeType": "application/json", "text": "{\"error\":\"token expired\"}" } },
    "timings":  { "dns": 0, "connect": 0, "ssl": 0, "send": 1, "wait": 40, "receive": 5 } } ] } }
```

Support teams ask for HAR files because they show exactly what went wrong. But they also contain **everything** the browser sent: session cookies, bearer tokens, API keys, passwords typed into forms, emails, card numbers. In 2023 attackers who got into Okta's support system used session tokens from customers' uploaded HAR files to break into those customers.

## 3. The big idea of SafeTrace

Deleting secrets is easy, but a HAR file with all credentials deleted often hides the bug (was it the same token both times? had it expired?). SafeTrace **replaces** each secret with a **label** that is the same every time the same value appears (`<JWT_2>` in requests #7 and #8), keeps **safe facts** next to it (type, length, JWT algorithm and expiry), and then **proves** two things:

1. no original secret is left (the leak check), and
2. the diagnosis is the same before and after cleaning (the benchmark's headline number).

Everything runs on your machine: in a Web Worker in the browser, or in the CLI.

## 4. Every concept, in plain words

| Concept | Plain words |
|---|---|
| Secret / redaction | A value that must not leave the company; hiding it is a redaction. |
| Label | The stand-in text, `<TYPE_n>`, e.g. `<SESSION_1>`. |
| Consistent replacement | Same value → same label everywhere in the file. |
| Counter, not hash | Labels count up per type (1, 2, 3…). A hash of a short secret (a phone number) can be reversed by trying all phone numbers. |
| Safe facts | What we keep about a hidden value: type, length, JWT `alg` and `exp`. Stored in `log._safetrace`. |
| Detection layers | Ways to spot a secret: by **name** (`password`, `Authorization`), by **format** (JWT, `ghp_…` GitHub keys), by **randomness** (entropy), and **personal data** (email, phone, card). |
| Entropy | A measure of how unpredictable characters are. `aaaaaaa` has low entropy; `q8Zt3LxP0vN7` high. Machine-made secrets are high-entropy. |
| Luhn check | A checksum every real card number passes. Filters out random 16-digit numbers. |
| Encodings | The same secret can be written raw, URL-encoded (`@` → `%40`), or base64 (`hello` → `aGVsbG8=`). We search for all of them. |
| Base64 container | A base64 string whose decoded text holds a secret (the `prefs` cookie holds an email). We decode, replace inside, re-encode. |
| Leak check | After cleaning, search the output for every original value in every encoding. Any hit blocks the download. |
| Aho–Corasick | An algorithm that finds many fixed strings in one pass over a text, instead of one pass per string. |
| Diagnosis rule | A function that looks at the requests and returns a finding (what is wrong), evidence (which requests) and a next step. |
| Same diagnosis | The same rules fire on exactly the same request numbers before and after cleaning. |
| Web Worker | A background thread in the browser. Heavy work there does not freeze the page. |
| CSP `connect-src 'none'` | The browser refuses any network connection made by the page's code. |
| Held-out set | Test data you never look at while building, so the final score is honest. |
| False alarm | Something hidden that was not a secret (a build id, a UUID). |

## 5. What each file does

### `packages/core` (the cleaner)

| File | What it does |
|---|---|
| `src/har.ts` | HAR types, `parseHar` (parse + friendly errors), header helpers. |
| `src/types.ts` | The list of secret types (`AUTH`, `SESSION`, `JWT`, …) and the `Detection` record. |
| `src/names.ts` | Key-name rules: splits `accessToken` into words and decides "token", "session", "safe id" or "neutral". |
| `src/patterns.ts` | Format detectors: JWT, vendor API keys, private keys, emails, phones, cards; and `key: "value"` pairs inside scripts. |
| `src/entropy.ts` | `looksRandom`: long, token-shaped, mixed upper/lower/digits, high entropy, not a UUID or hex hash. |
| `src/luhn.ts` | Card checksum and card-network prefixes. |
| `src/jwt.ts` | Reads a JWT's header and payload (no verification) to get `alg`, `exp`, `iat`. |
| `src/encoding.ts` | Base64 and URL encoding helpers; the list of text encodings; base64 fragments for the leak check. |
| `src/detect.ts` | **The detection pass.** Walks every header, cookie, query parameter, body and nested value and records each secret with why and where. |
| `src/labeler.ts` | Hands out `<TYPE_n>` labels from per-type counters. |
| `src/matcher.ts` | Aho–Corasick multi-pattern search (with an ASCII lookup table for speed). |
| `src/sanitize.ts` | **The pipeline:** detect → label → replace all encodings → safe facts → leak check. |
| `src/leakcheck.ts` | Searches the cleaned file for every original value (raw, URL-encoded, base64 at 3 alignments). |
| `src/fakes.ts` | Seeded random generator and fake-secret makers (used by sample, tests, benchmark). |
| `src/builder.ts` | Helpers to build HAR entries in code. |
| `src/sample.ts` | The built-in sample, generated at run time. |
| `src/index.ts` | What the package exports. |

### `packages/diagnose` (the doctor)

| File | What it does |
|---|---|
| `src/types.ts` | `Finding` (rule, title, severity, summary, evidence, next step) and `Rule`. |
| `src/context.ts` | Time-ordered rows and helpers shared by rules, including `jwtFacts`, which reads a JWT **or** a label's safe facts. |
| `src/rules/*.ts` | One rule per file: `expiredToken`, `cors`, `redirectLoop`, `rateLimited`, `cookieDropped`, `mixedContent`, `slow` (server vs network), `failures` (first vs knock-on), `largeResponse`, `missingCache`, `serverError`, `duplicates` (same GET 5+ times in 10 s), `networkError` (DNS, refused, blocked by client). |
| `src/index.ts` | `diagnose(har)` runs all rules; `sameDiagnosis(a, b)` compares two results. |
| `src/report.ts` | The one-page HTML report, built only from the clean file. |

### `apps/web` (the page)

| File | What it does |
|---|---|
| `index.html` | Page shell; the CSP placeholder is filled at build time. |
| `vite.config.ts` | Build config and the CSP (`connect-src 'none'`), added only to production builds. |
| `src/worker.ts` | Web Worker: parse, clean, diagnose, export. |
| `src/protocol.ts` | The messages between page and worker. |
| `src/App.tsx` | Page state, talks to the worker, triggers downloads with local `blob:` URLs. |
| `src/components/*` | `DropZone`, `Summary` (counts, leak check, downloads), `Findings`, `Waterfall`, `Redactions` (before/after table with untick). |
| `src/styles.css` | Black and white styling. |

### `apps/cli`

`src/main.ts`: `clean`, `diagnose`, `sample`; exit codes 0/1/2/3; `run()` is exported so tests can call it without a subprocess.

### `bench/` (the measuring stick)

| File | What it does |
|---|---|
| `sites.txt` | The 30 public home pages. |
| `record.ts` | Records one HAR per site with a fresh, logged-out browser; writes `results/real_sites.json`. |
| `plant.ts` | Inserts fake secrets at random places (header, cookie, query, JSON, form, HTML, path, base64 blob) and encodings, and remembers them. |
| `generate.ts` | Makes synthetic sessions with look-alikes and known faults; fixed-seed dev/held-out split. |
| `evaluate.ts` | Scores one file: caught/missed, false alarms, same diagnosis, faults found. |
| `bigfile.ts`, `perf-child.ts` | The 100 MB time and memory test (in a separate process). |
| `run.ts` | Runs all sets, writes `results/bench.json`. |
| `publish.ts` | Copies numbers into the README table and `CV_NUMBERS.md`. |

### Root scripts

`run.sh` (start the app), `verify.sh` (all checks), `run_benchmark.sh` (benchmark + publish), `scripts/env.sh` (puts the local Node on PATH), `scripts/get-node.sh` (downloads Node into `.tools` if missing), `scripts/screenshot.ts` (makes `docs/screenshot.png`), `playwright.config.ts`, `vitest.config.ts`, `eslint.config.js`, `tsconfig.json`.

## 6. One real example, traced step by step

We follow the **expired token** in the sample: requests #7 and #8 carry `Authorization: Bearer <a JWT>` whose `exp` is 08:55:00 UTC, while the requests were sent at 09:00:05 UTC. Both got `401`.

**Step 1: the token is made.** `packages/core/src/sample.ts:19` creates it with `fakeJwt(rng, { exp: t(-5 * 60 * 1000) })`, five minutes before the recording starts; line 50 puts it in request #7's `authorization` header.

**Step 2: the page hands the file to the worker.** In the browser, `apps/web/src/App.tsx` posts `{ type: 'open', file }`; `apps/web/src/worker.ts:84` receives it and calls `handle`, which reads the text, calls `parseHar` (`packages/core/src/har.ts`), runs `diagnose(original)` to remember the "before" findings, then calls `runClean` (`worker.ts:31`), which calls `sanitize`.

**Step 3: detection finds the header.** `sanitize` (`packages/core/src/sanitize.ts:43`) starts with `detectSecrets` (`detect.ts:291`). For each entry, `inspectEntry` (`detect.ts:250`) sends each request header to `inspectHeader` (`detect.ts:254`). The name is `authorization`, so the branch at `detect.ts:214` strips the scheme word `Bearer` and calls `c.add(credential, 'AUTH', …)` at `detect.ts:217`.

**Step 4: the type is refined.** `Collector.add` (`detect.ts:37`) calls `refineType` (`detect.ts:45`). `isJwt` (`jwt.ts:28`) sees three base64url parts whose header and payload decode to JSON, so the type becomes `JWT` (`detect.ts:40`).

**Step 5: a label is given.** Back in `sanitize`, each distinct value gets a label at `sanitize.ts:52` from `Labeler.next` (`labeler.ts:8`): this is the second JWT seen, so `<JWT_2>`. Because the type is JWT, `parseJwt` (`jwt.ts:8`) stores `{ alg: 'HS256', exp: 1768467300, iat: 1768463700 }` (`sanitize.ts:57`).

**Step 6: every encoding becomes a pattern.** `sanitize.ts:74` adds the raw token and its URL-encoded forms as patterns that map to `<JWT_2>`. All patterns go into one `Matcher` (`matcher.ts:11`).

**Step 7: the file is rebuilt.** `rewrite` (`sanitize.ts:122`, called at line 90) copies the whole HAR, passing every string through `replaceWith` (`sanitize.ts:107`), which asks `findReplaceable` (`matcher.ts:95`) for leftmost-longest matches. Request #7's header becomes:

```
authorization: Bearer <JWT_2>
```

**Step 8: safe facts are written.** `sanitize.ts:100` sets `log._safetrace.redactions`, which now contains:

```json
{ "label": "<JWT_2>", "type": "JWT", "length": 181, "jwt": { "alg": "HS256", "exp": 1768467300, "iat": 1768463700 } }
```

**Step 9: the leak check runs.** `sanitize.ts:103` calls `findLeaks` (`leakcheck.ts:18`) with every original value. It builds patterns for the raw value, its URL-encodings and its base64 fragments, scans every string (skipping text inside labels and the `_safetrace` block) and finds nothing, so `ok` is `true` and the Download button is enabled.

**Step 10: the diagnosis runs on the clean file.** `diagnose` (`packages/diagnose/src/index.ts:26`) runs every rule. `expiredToken` (`rules/expiredToken.ts:5`) takes each credential of each request (line 10) and asks `jwtFacts` for its `exp` (line 11). In the clean file the credential is the label `<JWT_2>`, so `jwtFacts` (`context.ts:32`) sees `isLabel` (line 34) and looks the label up in `_safetrace` (line 35) instead of decoding a token. `exp * 1000` is earlier than the request start (line 12), so requests #7 and #8 become evidence (line 20).

**Step 11: before equals after.** `sameDiagnosis` (`index.ts:37`) compares `rule:evidence` keys of both runs. The original file gave `expired-token:7,8` by decoding the real token; the clean file gives `expired-token:7,8` from the safe facts. Same, so the page shows "Diagnosis before/after: identical" (`worker.ts:45`).

## 7. Why each design choice was made (and the alternative)

| Choice | Why | Alternative and why not |
|---|---|---|
| Replace with labels, not delete | Keeps the file useful: you can see the same token reused, and debugging still works. | Delete or blank values: safe but often hides the bug. |
| Counter labels `<TYPE_n>` | Reveals nothing about the value. | Hash labels (`<SESSION_ab12>`): stable across files, but a hash of a short or guessable value (phone, PIN, password) can be brute-forced. |
| Keep type, length, JWT alg/exp | Exactly what debugging needs and nothing that grants access. | Keep nothing (lose the expired-token diagnosis) or keep the JWT payload (may contain emails, user ids). |
| Layered detection (name → format → entropy → PII) | Each layer catches what the others miss: names catch short passwords, formats catch keys anywhere, entropy catches unknown tokens. | Only a list of header names (misses keys in bodies), or only entropy (flags every hash, misses low-entropy passwords). |
| UUIDs and plain hex are not "random" | Asset hashes, ETags, trace ids are everywhere and harmless. | Flag them: many false alarms; users stop trusting the tool. |
| Judge base64 by what is inside | A pagination cursor `eyJwYWdlIjoxfQ==` is `{"page":1}`, not a secret; a cookie with base64 JSON holding an email gets the email hidden and is re-encoded. | Treat any base64 as random: 545 false alarms on the dev set before this change. |
| Leak check after cleaning, blocking export | Defence in depth: if replacement misses an encoding, nothing leaves. It caught two real bugs during development (URL-encoded base64 in forms, non-UTF-8 base64 bodies). | Trust the replacer: one subtle bug leaks secrets silently. |
| Aho–Corasick | One pass over 100 MB for all patterns. | One `replaceAll` per pattern: hundreds of passes; or a giant regex alternation: slow backtracking. |
| Web Worker | Parsing 100 MB of JSON takes seconds; the page stays responsive. | Main thread: frozen tab, "page unresponsive" dialogs. |
| CSP `connect-src 'none'` | A hard guarantee from the browser, not a promise from our code. | "We don't upload" in a privacy notice: unverifiable. |
| Run TypeScript directly with Node type stripping | No build step for the CLI, benchmark and tests; fewer dependencies. | `tsc` build to `dist/` or `tsx`: extra tooling, two copies of code. |
| Fake secrets generated at run time | Real-looking keys in committed files trip GitHub push protection and teach scanners bad habits. | Fixture files with fake keys: blocked pushes. |
| Fixed-seed dev/held-out split | Rules were tuned on dev only; held-out numbers are not tuned. | Tune on everything: inflated numbers. |
| Rules as small pure functions | Each is easy to test and explain; adding one is one file. | One big analyser: hard to test and reason about. |

## 8. The benchmark, explained

- **Generated** (`bench/generate.ts`): 240 synthetic app sessions. Each has hashed assets, API calls with UUIDs, build ids, ETags and base64 cursors (harmless look-alikes), 3–8 planted fake secrets, and 0–2 known faults in several variants. File *i* uses seed `1000 + i`; `splitOf` puts about half into **held-out**. Development only used `node bench/run.ts --split dev`, which prints dev misses; held-out misses are never printed.
- **Real** (`bench/record.ts`): one logged-out visit per site in `bench/sites.txt` with a fresh browser context. Sites that blocked the headless browser are skipped. Files stay in `real_hars/` (not committed).
- **Real + planted**: copies of the real files with 10 fake secrets each.
- **Caught** means the planted value appears nowhere in the cleaned file, raw, URL-encoded or base64 (checked with the same `findLeaks` function). **False alarm** means a hidden value that overlaps no planted secret (only countable on generated files, where every secret is known). **Same diagnosis** means identical `rule:evidence` keys.
- **Performance**: a ~100 MB file is cleaned in a separate process; `process.resourceUsage().maxRSS` gives peak memory.

## 9. 20 likely interview questions, with answers

1. **What problem does SafeTrace solve?** HAR files help debug web problems but contain live credentials and personal data. SafeTrace hides those values with consistent labels, keeps the file debuggable, proves nothing leaked, and runs locally so the file is never uploaded.

2. **How is it different from existing sanitizers like Cloudflare's?** Those remove secrets. SafeTrace additionally measures that the diagnosis is unchanged by cleaning: it runs 13 diagnosis rules on the original and the clean file and compares which rules fire on which requests. It also keeps safe facts (JWT expiry) so time-based bugs stay visible.

3. **Why labels and not deletion?** Deletion destroys relationships. With labels you can see that requests 4 and 9 used the same token, or that a new session started after a redirect.

4. **Why a counter instead of a hash for labels?** A hash leaks information: an attacker can hash every phone number or common password and match. A counter carries no information about the value.

5. **How do you detect secrets?** Four layers: key names (`Authorization`, `sid`, `api_key`), formats (JWT structure, vendor key prefixes like `ghp_`, `AKIA`), high entropy in key/value positions, and personal data (email, formatted phone, Luhn-valid card). Values that are JSON, form-encoded or base64 are unpacked and inspected recursively.

6. **How do you avoid flagging every hash and UUID?** `looksRandom` rejects UUIDs and pure hex, requires mixed case and digits, and name rules mark `id`, `hash`, `etag`, `build`, `trace` as safe. Base64 that decodes to text is judged by its content. On held-out generated data this gives 0 false alarms per file; on real data false alarms are not measurable without labels.

7. **What is the leak check and why have it if replacement already ran?** It searches the output for every original value raw, URL-encoded and as base64 at all three byte alignments. It is a second, independent line of defence; during development it caught two real replacement bugs and blocked those outputs.

8. **Why three base64 alignments?** Base64 turns 3 bytes into 4 characters. A secret inside a bigger blob can start at byte offset 0, 1 or 2 within a 3-byte group, giving three different encodings. We keep only the characters that depend solely on the secret's own bits.

9. **What is Aho–Corasick and why use it?** It builds a trie of all patterns with failure links so one left-to-right pass finds every occurrence of every pattern. With hundreds of secrets times several encodings, it is the difference between one pass and hundreds over 100 MB. I added an ASCII transition table so most characters cost one array read.

10. **How does the expired-token rule still work after the token is hidden?** The cleaner stores the JWT's `alg` and `exp` in `log._safetrace` next to its label. The rule's helper `jwtFacts` decodes a raw JWT or, if it sees a label, reads the stored facts. Same answer either way.

11. **How do you guarantee the web page cannot upload the file?** The production build has a CSP with `connect-src 'none'`, enforced by the browser. A Playwright test records all requests, asserts none happen after load, and checks that `fetch` to an outside URL is blocked.

12. **Why a Web Worker?** Parsing and scanning a 100 MB JSON file takes seconds; on the main thread the page would freeze. The worker gets the `File` object, does all work, and returns a small view model; downloads are `Blob`s turned into local `blob:` URLs.

13. **How does the CORS rule decide a request failed?** For cross-origin requests that carry an `Origin` header and are in CORS mode, it flags status 0, rejected preflights, missing or mismatched `Access-Control-Allow-Origin`, or `*` with cookies. It skips POSTs without Chrome's resource type unless they failed outright, to avoid flagging analytics beacons.

14. **How do you tell slow server from slow network?** From HAR timings: if `wait` (time to first byte) is at least 60% of a slow request's time, the server is slow; if DNS, connect, TLS and download dominate, the network is.

15. **How did you keep the benchmark honest?** A fixed-seed split into dev and held-out; development only printed dev misses; the README reports held-out. Numbers are written by a script into `results/bench.json` and copied by another script into the README. I also disclose that two fixes came from real-file leak-check failures and that the generator and rules share an author.

16. **What are the weaknesses?** Random tokens in free HTML text or URL paths without a telling name, hex tokens under "safe" names like `nonce`, values shorter than 6 characters, and narrow personal-data coverage (no names, addresses or IPs). TOKEN and PASSWORD are the weakest types in the results table.

17. **How fast is it?** On a ~100 MB file the full Node pipeline takes about 7 seconds; peak memory was 540–650 MB across runs (the exact figures of the last run are in the README table, generated from `results/bench.json`). Two regexes were rewritten after profiling: the email regex now starts at each `@`, and quoted key/value search starts at sensitive words.

18. **How do you handle base64 response bodies?** If the MIME type is textual and the bytes are UTF-8, the text is decoded, cleaned and re-encoded. Otherwise the bytes are matched as a binary string, so ASCII secrets in latin-1 scripts are still removed. Images are left byte-for-byte identical when nothing matches.

19. **Why TypeScript strict mode and very few dependencies?** Strict mode catches null and index mistakes in a codebase that walks untrusted JSON. Fewer dependencies mean a smaller attack surface for a tool that handles secrets and less to audit; the web app's runtime dependencies are only React.

20. **What would you do next?** Add a public-suffix list for exact site matching, detect secrets in free text with a context model trained on labelled HARs, add IP and name detection, measure the browser worker's speed directly, and collect a small hand-labelled real set to measure false alarms on real traffic.
