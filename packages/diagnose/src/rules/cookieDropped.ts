// Cookies the browser rejects or does not send: SameSite=None without Secure, Secure over http,
// and Lax/Strict cookies missing from cross-site requests.
import { cookieNamesSent, reqHeader, resHeaders, siteOf } from '../context.ts';
import type { Row, Rule } from '../types.ts';

interface SetCookie {
  name: string;
  sameSite: string; // lower-case, '' when absent (browsers then treat it as Lax)
  secure: boolean;
  row: Row;
}

function parseSetCookie(line: string, row: Row): SetCookie | null {
  const parts = line.split(';').map((p) => p.trim());
  const name = parts[0]?.split('=')[0]?.trim();
  if (!name) return null;
  const attrs = parts.slice(1).map((p) => p.toLowerCase());
  const sameSite = attrs.find((a) => a.startsWith('samesite='))?.slice('samesite='.length) ?? '';
  return { name, sameSite, secure: attrs.includes('secure'), row };
}

export const cookieDropped: Rule = ({ rows }) => {
  const evidence = new Set<number>();
  const reasons = new Set<string>();
  const accepted: SetCookie[] = [];
  for (const row of rows) {
    for (const header of resHeaders(row.entry, 'set-cookie')) {
      for (const line of header.split('\n')) {
        const c = parseSetCookie(line, row);
        if (!c) continue;
        if (c.sameSite === 'none' && !c.secure) {
          evidence.add(row.index);
          reasons.add(`"${c.name}" has SameSite=None without Secure, so the browser rejects it`);
        } else if (c.secure && row.url?.protocol === 'http:') {
          evidence.add(row.index);
          reasons.add(`"${c.name}" is Secure but was set over http`);
        } else {
          accepted.push(c);
        }
      }
    }
  }
  // A Lax/Strict cookie not sent on a later cross-site request to the same host.
  for (const c of accepted) {
    if (c.sameSite === 'none' || !c.row.url) continue;
    const host = c.row.url.host;
    for (const later of rows) {
      if (later.start <= c.row.start || later.url?.host !== host) continue;
      const origin = reqHeader(later.entry, 'origin');
      if (!origin || origin === 'null') continue;
      let originSite: string;
      try {
        originSite = siteOf(new URL(origin).host);
      } catch {
        continue;
      }
      if (originSite !== siteOf(host) && !cookieNamesSent(later.entry).has(c.name)) {
        evidence.add(c.row.index).add(later.index);
        reasons.add(`"${c.name}" (SameSite=${c.sameSite || 'Lax by default'}) was not sent on a cross-site request`);
      }
    }
  }
  if (evidence.size === 0) return [];
  return [{
    rule: 'cookie-dropped',
    title: 'Cookie dropped by SameSite/Secure',
    severity: 'error',
    summary: [...reasons].slice(0, 3).join('; ') + '.',
    evidence: [...evidence].sort((a, b) => a - b),
    nextStep: 'Cross-site cookies need "SameSite=None; Secure" and HTTPS. Set Secure cookies only over HTTPS.',
  }];
};
