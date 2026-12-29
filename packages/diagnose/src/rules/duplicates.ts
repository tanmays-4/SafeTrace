// The same GET sent many times in a short window: a retry loop or a component re-rendering in a loop.
import { shortUrl } from '../context.ts';
import type { Rule } from '../types.ts';

export const DUPLICATE_COUNT = 5;
const WINDOW_MS = 10_000;

export const duplicates: Rule = ({ rows }) => {
  const byUrl = new Map<string, typeof rows>();
  for (const row of rows) {
    if (row.entry.request.method !== 'GET') continue;
    const list = byUrl.get(row.entry.request.url) ?? [];
    list.push(row);
    byUrl.set(row.entry.request.url, list);
  }
  const evidence: number[] = [];
  let worst = '';
  let worstCount = 0;
  for (const list of byUrl.values()) {
    // Sliding window over requests to the same URL (rows are already in time order).
    for (let i = 0, j = 0; j < list.length; j++) {
      while (list[j]!.start - list[i]!.start > WINDOW_MS) i++;
      if (j - i + 1 >= DUPLICATE_COUNT) {
        const burst = list.slice(i, j + 1);
        evidence.push(...burst.map((r) => r.index));
        if (burst.length > worstCount) {
          worstCount = burst.length;
          worst = shortUrl(burst[0]!);
        }
      }
    }
  }
  if (evidence.length === 0) return [];
  return [{
    rule: 'duplicate-requests',
    title: 'Repeated identical requests',
    severity: 'warning',
    summary: `The same GET was sent ${worstCount} or more times within ${WINDOW_MS / 1000} s (e.g. ${worst}).`,
    evidence: [...new Set(evidence)].sort((a, b) => a - b),
    nextStep: 'Look for a retry loop without back-off, or a component that refetches on every render; cache or deduplicate the call.',
  }];
};
