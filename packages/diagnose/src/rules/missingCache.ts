// Static assets served with no caching headers are downloaded again on every visit.
import { isStaticAsset, resHeader } from '../context.ts';
import type { Rule } from '../types.ts';

const CACHE_HEADERS = ['cache-control', 'expires', 'etag', 'last-modified'];

export const missingCache: Rule = ({ rows }) => {
  const hits = rows.filter((r) => r.status === 200 && isStaticAsset(r) && CACHE_HEADERS.every((h) => !resHeader(r.entry, h)));
  if (hits.length === 0) return [];
  return [{
    rule: 'missing-cache-headers',
    title: 'Missing cache headers',
    severity: 'info',
    summary: `${hits.length} static asset(s) had no Cache-Control, Expires, ETag or Last-Modified header.`,
    evidence: hits.map((r) => r.index),
    nextStep: 'Serve fingerprinted assets with "Cache-Control: public, max-age=31536000, immutable" and others with an ETag.',
  }];
};
