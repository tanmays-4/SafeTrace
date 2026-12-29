# CV numbers

Every value below is copied by `bench/publish.ts` from [results/bench.json](results/bench.json),
which `./run_benchmark.sh` writes. Re-run that command to reproduce them (run on 2026-12-29).

```latex
\newcommand{\stSecrets}{917}  % planted secrets tested in held-out and real files
\newcommand{\stCaught}{91.2}   % percent of them caught, one decimal, no % sign
\newcommand{\stSites}{21}   % real public sites recorded
\newcommand{\stSame}{100.0}   % percent of files with the same diagnosis before and after, no % sign
```

| Macro | Value | Where it comes from |
|---|---|---|
| `\stSecrets` | 917 | `cv.stSecrets` = `generated.heldout.planted` (707) + `realPlanted.planted` (210) |
| `\stCaught` | 91.2 | `cv.stCaught` = caught (650 + 186) / 917; "caught" means the value appears nowhere in the cleaned file, raw, URL-encoded or base64 |
| `\stSites` | 21 | `real.sitesRecorded`, from `results/real_sites.json` written by `node bench/record.ts` |
| `\stSame` | 100.0 | `cv.stSame` over 165 files (held-out generated + real + real-with-planted): same rules firing on the same requests before and after cleaning |

Command: `./run_benchmark.sh` · Results file: `results/bench.json`
