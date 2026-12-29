// The first failing request is usually the root cause; failures after it are often knock-on effects.
import { isFailure, shortUrl } from '../context.ts';
import type { Finding, Rule } from '../types.ts';

export const failures: Rule = ({ rows }) => {
  const failed = rows.filter(isFailure);
  const first = failed[0];
  if (!first) return [];
  const out: Finding[] = [{
    rule: 'first-failure',
    title: 'First failure',
    severity: 'error',
    summary: `The first failing request was ${first.entry.request.method} ${shortUrl(first)} (status ${first.status}). Start here.`,
    evidence: [first.index],
    nextStep: 'Fix this request first, then record again: later failures may disappear with it.',
  }];
  const later = failed.slice(1).filter((r) => r.start >= first.start);
  if (later.length) {
    out.push({
      rule: 'knock-on-failures',
      title: 'Knock-on failures',
      severity: 'info',
      summary: `${later.length} later request(s) also failed; they started after the first failure and may be caused by it.`,
      evidence: later.map((r) => r.index),
      nextStep: 'Re-check these after fixing the first failure before investigating them one by one.',
    });
  }
  return out;
};
