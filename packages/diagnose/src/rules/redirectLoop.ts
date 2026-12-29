// Redirects that come back to a URL already visited in the same chain, or chains that never end.
import { resHeader } from '../context.ts';
import type { Row, Rule } from '../types.ts';

const MAX_CHAIN = 10;

function target(row: Row): string | null {
  const location = resHeader(row.entry, 'location') || row.entry.response.redirectURL;
  if (!location) return null;
  try {
    return new URL(location, row.entry.request.url).href;
  } catch {
    return null;
  }
}

const href = (row: Row) => row.url?.href ?? row.entry.request.url;

export const redirectLoop: Rule = ({ rows }) => {
  const inChain = new Set<number>();
  const evidence: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i]!;
    if (inChain.has(first.index) || first.status < 300 || first.status >= 400) continue;
    const chain: Row[] = [];
    const visited = new Set<string>();
    let loop = false;
    let cur: Row | undefined = first;
    let pos = i;
    while (cur && cur.status >= 300 && cur.status < 400) {
      if (visited.has(href(cur))) {
        loop = true;
        break;
      }
      visited.add(href(cur));
      chain.push(cur);
      inChain.add(cur.index);
      const next = target(cur);
      if (!next) break;
      const found = rows.findIndex((r, k) => k > pos && href(r) === next);
      if (found === -1) break;
      pos = found;
      cur = rows[found];
    }
    if (loop || chain.length >= MAX_CHAIN) evidence.push(...chain.map((r) => r.index));
  }
  for (const row of rows) {
    if (/TOO_MANY_REDIRECTS/i.test(String(row.entry.response._error ?? ''))) evidence.push(row.index);
  }
  if (evidence.length === 0) return [];
  return [{
    rule: 'redirect-loop',
    title: 'Redirect loop',
    severity: 'error',
    summary: `${evidence.length} redirect(s) form a loop: the browser keeps being sent back to a URL it already visited.`,
    evidence: [...new Set(evidence)].sort((a, b) => a - b),
    nextStep: 'Look at the Location headers in the chain; usually a login or locale redirect fires because a cookie is missing or not accepted.',
  }];
};
