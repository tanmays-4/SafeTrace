// 5xx responses: the server itself failed.
import { shortUrl } from '../context.ts';
import type { Rule } from '../types.ts';

export const serverError: Rule = ({ rows }) => {
  const hits = rows.filter((r) => r.status >= 500 && r.status < 600);
  if (hits.length === 0) return [];
  return [{
    rule: 'server-error',
    title: 'Server error (5xx)',
    severity: 'error',
    summary: `${hits.length} request(s) failed on the server, first: ${shortUrl(hits[0]!)} (${hits[0]!.status}).`,
    evidence: hits.map((r) => r.index),
    nextStep: 'Find these requests in server logs (by time and path) for the stack trace.',
  }];
};
