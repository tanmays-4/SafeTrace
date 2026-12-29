// An https page loading resources over plain http (blocked or warned by browsers).
import { reqHeader } from '../context.ts';
import type { Rule } from '../types.ts';

export const mixedContent: Rule = ({ rows }) => {
  const first = rows[0];
  if (!first) return [];
  const pageIsHttps = first.url?.protocol === 'https:';
  const hits = rows.filter((r) => {
    if (r === first || r.url?.protocol !== 'http:') return false;
    const referer = reqHeader(r.entry, 'referer');
    return referer ? referer.startsWith('https:') : pageIsHttps;
  });
  if (hits.length === 0) return [];
  return [{
    rule: 'mixed-content',
    title: 'Mixed content',
    severity: 'warning',
    summary: `${hits.length} resource(s) were requested over http from an https page; browsers block or downgrade these.`,
    evidence: hits.map((r) => r.index),
    nextStep: 'Serve these resources over https (or use protocol-relative/https URLs in the page).',
  }];
};
