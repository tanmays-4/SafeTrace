// Shared helpers for rules: time-ordered rows, header access, and JWT facts that work before AND after cleaning.
import { headerValue, headerValues, isLabel, parseJwt, type Har, type HarEntry, type JwtFacts } from '@safetrace/core';
import type { Context, Row } from './types.ts';

export function buildContext(har: Har): Context {
  const rows: Row[] = har.log.entries.map((entry, index) => {
    const start = Date.parse(entry.startedDateTime);
    let url: URL | null = null;
    try {
      url = new URL(entry.request.url);
    } catch {
      url = null;
    }
    return { index, entry, start, end: start + Math.max(0, entry.time || 0), url, status: entry.response.status };
  });
  rows.sort((a, b) => a.start - b.start || a.index - b.index);
  return { har, rows };
}

export const reqHeader = (e: HarEntry, name: string) => headerValue(e.request.headers, name);
export const resHeader = (e: HarEntry, name: string) => headerValue(e.response.headers, name);
export const resHeaders = (e: HarEntry, name: string) => headerValues(e.response.headers, name);

export function isFailure(row: Row): boolean {
  return row.status === 0 || row.status >= 400;
}

/**
 * JWT facts for a value that is either a raw JWT (original file) or a SafeTrace label (cleaned file).
 * This is what lets the expired-token rule give the same answer before and after cleaning.
 */
export function jwtFacts(value: string, har: Har): JwtFacts | null {
  const v = value.trim();
  if (isLabel(v)) {
    const fact = har.log._safetrace?.redactions.find((r) => r.label === v);
    return fact?.jwt ?? null;
  }
  return parseJwt(v);
}

/** Bearer tokens and cookie values sent with a request. */
export function credentialsOf(e: HarEntry): string[] {
  const out: string[] = [];
  const auth = reqHeader(e, 'authorization');
  if (auth) out.push(auth.replace(/^\w+\s+/, ''));
  const cookie = reqHeader(e, 'cookie');
  if (cookie) for (const pair of cookie.split(';')) out.push(pair.slice(pair.indexOf('=') + 1));
  return out;
}

export function cookieNamesSent(e: HarEntry): Set<string> {
  const names = new Set<string>();
  const cookie = reqHeader(e, 'cookie');
  if (cookie) for (const pair of cookie.split(';')) names.add(pair.split('=')[0]!.trim());
  for (const c of e.request.cookies ?? []) names.add(c.name);
  return names;
}

export function siteOf(host: string): string {
  // Good enough "registrable domain": last two labels. (A public-suffix list would be exact.)
  return host.split('.').slice(-2).join('.');
}

const STATIC_EXT = /\.(js|mjs|css|png|jpe?g|gif|svg|webp|avif|woff2?|ttf|ico)(\?|$)/i;
const STATIC_MIME = /^(text\/css|application\/javascript|text\/javascript|image\/|font\/)/i;

export function isStaticAsset(row: Row): boolean {
  const mime = row.entry.response.content.mimeType ?? '';
  return STATIC_MIME.test(mime) || STATIC_EXT.test(row.url?.pathname ?? '');
}

export function shortUrl(row: Row): string {
  return row.url ? `${row.url.host}${row.url.pathname}` : row.entry.request.url.slice(0, 80);
}
