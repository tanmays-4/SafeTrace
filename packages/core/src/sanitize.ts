// Sanitize = detect secrets, give each a label, replace every occurrence (in every encoding),
// leave safe facts behind, then run the leak check on the result.
import type { Har, JwtFacts, RedactionFacts } from './har.ts';
import { detectSecrets } from './detect.ts';
import { base64StyleOf, decodeBase64Text, TEXT_TRANSFORMS, textVariants, toBase64 } from './encoding.ts';
import { parseJwt } from './jwt.ts';
import { Labeler } from './labeler.ts';
import { findLeaks, type Leak } from './leakcheck.ts';
import { Matcher } from './matcher.ts';
import type { SecretType } from './types.ts';

export const SAFETRACE_VERSION = '0.1.0';

export interface Redaction {
  label: string;
  type: SecretType;
  length: number;
  reason: string; // why it was flagged (first detection)
  where: string; // where it was first seen
  entry: number; // entry index of first sighting, -1 outside entries
  occurrences: number; // how many times it was replaced
  kept: boolean; // the user unticked it as a false alarm
  jwt?: JwtFacts;
  /** The original value. Lives only in memory for the before/after view; never written to the output. */
  original: string;
}

export interface SanitizeOptions {
  /** Labels the user marked as false alarms: these values stay as they are. */
  keep?: Iterable<string>;
}

export interface SanitizeResult {
  clean: Har;
  redactions: Redaction[];
  leaks: Leak[];
  /** True when the leak check found nothing: only then may the file be exported. */
  ok: boolean;
}

const TEXTUAL_MIME = /(json|text|javascript|xml|html|x-www-form-urlencoded|graphql|csv)/i;

export function sanitize(har: Har, options: SanitizeOptions = {}): SanitizeResult {
  const { detections, containers } = detectSecrets(har);
  const keep = new Set(options.keep ?? []);

  // 1. One label per distinct value, in the order values were first seen (so labels are stable across runs).
  const labeler = new Labeler();
  const byValue = new Map<string, Redaction>();
  for (const d of detections) {
    if (byValue.has(d.value)) continue;
    const label = labeler.next(d.type);
    const redaction: Redaction = {
      label, type: d.type, length: d.value.length, reason: d.reason, where: d.where, entry: d.entry,
      occurrences: 0, kept: keep.has(label), original: d.value,
    };
    if (d.type === 'JWT') redaction.jwt = parseJwt(d.value) ?? undefined;
    byValue.set(d.value, redaction);
  }
  const active = [...byValue.values()].filter((r) => !r.kept);

  // 2. Literal patterns: each secret in each text encoding -> its label.
  const patterns: string[] = [];
  const owners: (Redaction | null)[] = [];
  const replacements: string[] = [];
  const seen = new Set<string>();
  const addPattern = (pattern: string, replacement: string, owner: Redaction | null) => {
    if (seen.has(pattern)) return;
    seen.add(pattern);
    patterns.push(pattern);
    replacements.push(replacement);
    owners.push(owner);
  };
  for (const r of active) for (const v of textVariants(r.original)) addPattern(v, r.label, r);

  // 3. Base64 blobs that hid a secret: decode, replace inside, re-encode in the same style.
  const secretMatcher = new Matcher(patterns);
  for (const c of containers) {
    const replaced = replaceWith(secretMatcher, replacements, c.decoded, null);
    if (replaced === c.decoded) continue;
    const reencoded = toBase64(replaced, base64StyleOf(c.encoded));
    // The blob itself may sit URL-encoded in a form body or query string.
    for (const f of TEXT_TRANSFORMS) addPattern(f(c.encoded), f(reencoded), null);
  }
  const matcher = new Matcher(patterns);
  const counts = new Array<number>(patterns.length).fill(0);
  const replaceString = (s: string) => replaceWith(matcher, replacements, s, counts);

  // 4. Rebuild the whole HAR with every string replaced.
  const clean = rewrite(har, replaceString) as Har;
  counts.forEach((n, i) => {
    const owner = owners[i];
    if (owner) owner.occurrences += n;
  });

  // 5. Safe facts next to each label, so the clean file is still useful (and diagnosable).
  const facts: RedactionFacts[] = active.map((r) => ({
    label: r.label, type: r.type, length: r.length, ...(r.jwt ? { jwt: r.jwt } : {}),
  }));
  clean.log._safetrace = { version: SAFETRACE_VERSION, redactions: facts };

  // 6. Leak check against every original value.
  const leaks = findLeaks(clean, active.map((r) => ({ label: r.label, value: r.original })));
  return { clean, redactions: [...byValue.values()], leaks, ok: leaks.length === 0 };
}

function replaceWith(matcher: Matcher, replacements: string[], s: string, counts: number[] | null): string {
  if (s.length < matcher.minLength) return s;
  const matches = matcher.findReplaceable(s);
  if (matches.length === 0) return s;
  let out = '';
  let cursor = 0;
  for (const m of matches) {
    out += s.slice(cursor, m.start) + replacements[m.pattern];
    cursor = m.end;
    if (counts) counts[m.pattern]!++;
  }
  return out + s.slice(cursor);
}

/** Deep copy with every string passed through `fn`. Base64 text bodies are decoded, cleaned and re-encoded. */
function rewrite(node: unknown, fn: (s: string) => string): unknown {
  if (typeof node === 'string') return fn(node);
  if (Array.isArray(node)) return node.map((item) => rewrite(item, fn));
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = rewrite(v, fn);
    if (obj.encoding === 'base64' && typeof obj.text === 'string') {
      const decoded = TEXTUAL_MIME.test(String(obj.mimeType ?? '')) ? decodeBase64Text(obj.text) : null;
      if (decoded !== null) {
        const cleaned = fn(decoded);
        if (cleaned !== decoded) out.text = toBase64(cleaned);
      } else {
        // Not UTF-8 text (latin-1 scripts, binaries): match byte-wise so ASCII secrets are still removed.
        const bytes = binaryString(obj.text);
        if (bytes !== null) {
          const cleaned = fn(bytes);
          if (cleaned !== bytes) out.text = btoa(cleaned);
        }
      }
    }
    return out;
  }
  return node;
}

function binaryString(b64: string): string | null {
  try {
    return atob(b64);
  } catch {
    return null;
  }
}
