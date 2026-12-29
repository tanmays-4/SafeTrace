// HTTP 429 Too Many Requests.
import { resHeader } from '../context.ts';
import type { Rule } from '../types.ts';

export const rateLimited: Rule = ({ rows }) => {
  const hits = rows.filter((r) => r.status === 429);
  if (hits.length === 0) return [];
  const retry = hits.map((r) => resHeader(r.entry, 'retry-after')).filter(Boolean);
  const hosts = [...new Set(hits.map((r) => r.url?.host ?? '?'))];
  return [{
    rule: 'rate-limited',
    title: 'Rate limited (429)',
    severity: 'warning',
    summary: `${hits.length} request(s) to ${hosts.join(', ')} were rejected with 429` + (retry.length ? ` (Retry-After: ${retry[0]}).` : '.'),
    evidence: hits.map((r) => r.index),
    nextStep: 'Back off and honour Retry-After; check for a retry loop or a burst of duplicate requests from the client.',
  }];
};
