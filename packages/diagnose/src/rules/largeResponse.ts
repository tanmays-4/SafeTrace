// Very large responses slow pages down and are often accidental (unpaginated APIs, uncompressed assets).
import { shortUrl } from '../context.ts';
import type { Rule } from '../types.ts';

export const LARGE_BYTES = 2_000_000;

export const largeResponse: Rule = ({ rows }) => {
  const hits = rows.filter((r) => Math.max(r.entry.response.content.size ?? 0, r.entry.response.bodySize ?? 0) >= LARGE_BYTES);
  if (hits.length === 0) return [];
  const biggest = hits.reduce((a, b) => ((a.entry.response.content.size ?? 0) >= (b.entry.response.content.size ?? 0) ? a : b));
  return [{
    rule: 'large-response',
    title: 'Very large response',
    severity: 'warning',
    summary: `${hits.length} response(s) were over ${LARGE_BYTES / 1e6} MB; largest ${((biggest.entry.response.content.size ?? 0) / 1e6).toFixed(1)} MB from ${shortUrl(biggest)}.`,
    evidence: hits.map((r) => r.index),
    nextStep: 'Paginate or filter API responses, compress text, and resize images.',
  }];
};
