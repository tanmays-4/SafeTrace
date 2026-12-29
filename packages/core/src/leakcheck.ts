// Final safety net: search the cleaned file for every original secret, raw, URL-encoded and base64.
// If any is still there, the caller must refuse to export the file.
import type { Har } from './har.ts';
import { base64Fragments, textVariants } from './encoding.ts';
import { Matcher } from './matcher.ts';

export interface Leak {
  label: string;
  encoding: 'raw' | 'url-encoded' | 'base64';
  path: string; // JSON path in the cleaned HAR where it was found
}

export interface SecretToCheck {
  label: string;
  value: string;
}

export function findLeaks(clean: Har, secrets: SecretToCheck[]): Leak[] {
  const patterns: string[] = [];
  const meta: { label: string; encoding: Leak['encoding'] }[] = [];
  const seen = new Set<string>();
  const add = (p: string, label: string, encoding: Leak['encoding']) => {
    if (seen.has(p)) return;
    seen.add(p);
    patterns.push(p);
    meta.push({ label, encoding });
  };
  for (const s of secrets) {
    textVariants(s.value).forEach((v, i) => add(v, s.label, i === 0 ? 'raw' : 'url-encoded'));
    for (const f of base64Fragments(s.value)) add(f, s.label, 'base64');
  }
  if (patterns.length === 0) return [];
  const matcher = new Matcher(patterns);
  const leaks: Leak[] = [];
  const visit = (node: unknown, path: string) => {
    if (typeof node === 'string') {
      const labels = labelSpans(node);
      for (const m of matcher.findAll(node)) {
        // A secret that happens to be a word inside its own label ("<PASSWORD_1>") is not a leak.
        if (labels.some(([a, b]) => m.start >= a && m.end <= b)) continue;
        const info = meta[m.pattern]!;
        leaks.push({ label: info.label, encoding: info.encoding, path });
        if (leaks.length > 1000) return; // enough to block; no need to list them all
      }
    } else if (Array.isArray(node)) {
      node.forEach((item, i) => visit(item, `${path}[${i}]`));
    } else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (k === '_safetrace') continue; // written by us: labels, types and numbers only
        visit(v, `${path}.${k}`);
      }
    }
  };
  visit(clean, '$');
  return leaks;
}

function labelSpans(s: string): [number, number][] {
  if (!s.includes('<')) return [];
  return [...s.matchAll(/<[A-Z_]+_\d+>/g)].map((m) => [m.index, m.index + m[0].length]);
}
