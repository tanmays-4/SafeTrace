// A cross-origin request the browser would block: missing or wrong Access-Control-Allow-Origin,
// a failed preflight, or a request that died with status 0.
import { reqHeader, resHeader } from '../context.ts';
import type { Row, Rule } from '../types.ts';

const CORS_TYPES = new Set(['fetch', 'xhr', 'font', 'preflight', 'script', 'stylesheet', 'image', 'other']);

function isCorsRequest(row: Row, origin: string): boolean {
  if (!row.url || row.url.origin === origin) return false;
  const type = row.entry._resourceType as string | undefined;
  if (type) return CORS_TYPES.has(type);
  // Without Chrome's resource type: a GET only carries Origin in CORS mode; a POST always does,
  // so for POST we only trust a hard failure (status 0).
  return row.entry.request.method !== 'POST' || row.status === 0;
}

export const cors: Rule = ({ rows }) => {
  const evidence: number[] = [];
  const reasons = new Set<string>();
  for (const row of rows) {
    const origin = reqHeader(row.entry, 'origin');
    if (!origin || origin === 'null' || !isCorsRequest(row, origin)) continue;
    const allow = resHeader(row.entry, 'access-control-allow-origin');
    const sentCookies = Boolean(reqHeader(row.entry, 'cookie'));
    let reason = '';
    if (row.status === 0) reason = 'request blocked (status 0)';
    else if (row.entry.request.method === 'OPTIONS' && row.status >= 400) reason = 'preflight rejected';
    else if (!allow) reason = 'no Access-Control-Allow-Origin header';
    else if (allow !== '*' && allow !== origin) reason = 'Access-Control-Allow-Origin does not match the page origin';
    else if (allow === '*' && sentCookies) reason = 'wildcard origin with credentials';
    if (reason) {
      evidence.push(row.index);
      reasons.add(reason);
    }
  }
  if (evidence.length === 0) return [];
  return [{
    rule: 'cors-failure',
    title: 'CORS failure',
    severity: 'error',
    summary: `${evidence.length} cross-origin request(s) would be blocked by the browser: ${[...reasons].join('; ')}.`,
    evidence,
    nextStep: 'On the API server, return Access-Control-Allow-Origin with the exact page origin (and Allow-Credentials if cookies are sent), and answer OPTIONS preflights with 2xx.',
  }];
};
