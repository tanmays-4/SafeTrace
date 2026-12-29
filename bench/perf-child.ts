// Runs the full pipeline on one file in a fresh process and reports time per stage and peak memory.
// A separate process keeps the peak-memory number honest (nothing else allocated in it).
import { readFileSync } from 'node:fs';
import { parseHar, sanitize } from '@safetrace/core';
import { diagnose } from '@safetrace/diagnose';

const file = process.argv[2]!;
const t0 = performance.now();
const text = readFileSync(file, 'utf8');
const t1 = performance.now();
const har = parseHar(text);
const t2 = performance.now();
const result = sanitize(har); // includes the leak check
const t3 = performance.now();
diagnose(har);
diagnose(result.clean);
const t4 = performance.now();
const out = JSON.stringify(result.clean);
const t5 = performance.now();
console.log(JSON.stringify({
  bytes: Buffer.byteLength(text),
  entries: har.log.entries.length,
  redactions: result.redactions.length,
  leakCheckOk: result.ok,
  outputBytes: out.length,
  ms: { read: Math.round(t1 - t0), parse: Math.round(t2 - t1), sanitizeAndLeakCheck: Math.round(t3 - t2), diagnoseTwice: Math.round(t4 - t3), serialize: Math.round(t5 - t4), total: Math.round(t5 - t0) },
  peakRssMB: Math.round(process.resourceUsage().maxRSS / 1024),
}));
